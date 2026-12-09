import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';

const up = new THREE.Vector3(0, 0, 1);
const cylinderAxis = new THREE.Vector3(0, 1, 0);
const colors = { robot: 0x94a9b8, joint: 0x263c4d, moving: 0x43c089, target: 0x679ef1,
  candidate: 0x8bceff, goal: 0xffcf72, measured: 0x39d898 };

function material(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: .58, metalness: .12 });
}

function box(size, xyz, paint) {
  const node = new THREE.Mesh(new THREE.BoxGeometry(...size), paint);
  node.position.set(...xyz);
  return node;
}

function cylinder(top, bottom, height, paint, open = false) {
  const node = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 28, 1, open), paint);
  node.quaternion.setFromUnitVectors(cylinderAxis, up);
  return node;
}

function vessel(radius, height, paint, tapered = false) {
  const node = new THREE.Group();
  const bottom = tapered ? .76 * radius : radius;
  const side = cylinder(radius, bottom, height, paint, true);
  const inside = cylinder(.9 * radius, .91 * bottom, height, paint, true);
  const floor = cylinder(bottom, bottom, .006, paint);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.955 * radius, .047 * radius, 10, 30), paint);
  floor.position.z = -.5 * height;
  rim.position.z = .5 * height;
  node.add(side, inside, floor, rim);
  return node;
}

function propsFor(task) {
  const green = material(colors.moving);
  const blue = material(colors.target);
  green.side = blue.side = THREE.DoubleSide;
  const moving = new THREE.Group();
  let target;
  if (task === 'lid') {
    moving.add(cylinder(.051, .051, .01, green), box([.028, .031, .023], [0, 0, .019], green));
    target = vessel(.051, .066, blue);
  } else if (task === 'basket') {
    moving.add(box([.046, .046, .048], [0, 0, 0], green));
    target = vessel(.108, .125, blue, true);
  } else {
    moving.add(vessel(.037, .088, green), box([.04, .023, .024], [-.053, 0, 0], green));
    target = vessel(.099, .052, blue, true);
  }
  const objects = new THREE.Group();
  objects.add(moving, target);
  return {objects, moving, target};
}

function gripper(color, opacity = 1) {
  const root = new THREE.Group();
  const paint = material(color);
  paint.opacity = opacity;
  paint.transparent = opacity < 1;
  const jaws = [-1, 1].map(side => box([.036, .009, .049], [0, side * .024, -.009], paint));
  root.add(box([.053, .067, .031], [0, 0, -.048], paint), ...jaws);
  return {
    root,
    set(pose, finger) {
      root.position.fromArray(pose);
      root.quaternion.fromArray(pose, 3).normalize();
      jaws[0].position.y = finger > 0 ? -.015 : -.027;
      jaws[1].position.y = -jaws[0].position.y;
    },
  };
}

function line(color) {
  return new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color }));
}

function updateLine(node, samples) {
  node.geometry.dispose();
  node.geometry = new THREE.BufferGeometry().setFromPoints(samples.map(p => new THREE.Vector3().fromArray(p)));
}

export function createTrajectoryView(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x0b131b);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.domElement.setAttribute('aria-label','Three-dimensional optimization and measured execution. Drag to orbit.');
  renderer.domElement.setAttribute('role','img');
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(37, 1, .02, 12);
  camera.up.copy(up);
  camera.position.set(1.32, -1.68, 1.86);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(-.15, 0, .83);
  controls.minDistance = .65;
  controls.maxDistance = 3.5;
  controls.maxPolarAngle = Math.PI * .51;
  controls.update();
  const ambient = new THREE.HemisphereLight(0xdceeff, 0x536270, 2.0);
  const key = new THREE.DirectionalLight(0xfff2df, 2.0);
  key.position.set(.6, -.4, 2);
  scene.add(ambient, key);
  scene.add(box([.8, .8, .05], [0, 0, .775], material(0x433b34)));
  const grid = new THREE.GridHelper(2, 20, 0x34525c, 0x253844);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -.002;
  scene.add(grid);
  const jointGeo = new THREE.SphereGeometry(.042, 16, 12);
  const linkGeo = new THREE.CylinderGeometry(.03, .038, 1, 16);
  const jointPaint = material(colors.joint);
  const linkPaint = material(colors.robot);
  const joints = Array.from({length: 8}, () => new THREE.Mesh(jointGeo, jointPaint));
  const links = Array.from({length: 7}, () => new THREE.Mesh(linkGeo, linkPaint));
  scene.add(...joints, ...links);
  const actual = gripper(colors.robot);
  const trial = gripper(colors.candidate, .54);
  const goal = gripper(colors.goal, .38);
  const candidates = line(colors.candidate);
  const measured = line(colors.measured);
  scene.add(actual.root, trial.root, goal.root, candidates, measured);
  for (const item of [trial.root, goal.root, candidates, measured]) item.visible = false;
  const particleGeo = new THREE.SphereGeometry(.0065, 10, 7);
  const particlePaint = material(0x409de9);
  const particles = Array.from({length: 9}, () => new THREE.Mesh(particleGeo, particlePaint));
  scene.add(...particles);
  let props;
  let lastFrame = -1;
  const direction = new THREE.Vector3();

  function render() {
    if (!host.clientWidth || !host.clientHeight) return;
    renderer.render(scene, camera);
  }
  new ResizeObserver(() => {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    render();
  }).observe(host);
  controls.addEventListener('change', render);

  function updateRobot(frame) {
    frame.links.forEach((p, index) => joints[index].position.fromArray(p));
    links.forEach((node, index) => {
      const a = joints[index].position;
      const b = joints[index + 1].position;
      direction.subVectors(b, a);
      node.position.copy(a).lerp(b, .5);
      node.scale.y = direction.length();
      if (node.scale.y > 1e-5) node.quaternion.setFromUnitVectors(cylinderAxis, direction.normalize());
    });
    actual.set(frame.gripper, frame.fingers);
    for (const [node, pose] of [[props.moving, frame.object], [props.target, frame.receptacle]]) {
      node.position.fromArray(pose);
      node.quaternion.fromArray(pose, 3).normalize();
    }
    particles.forEach((node, index) => {
      const point = frame.particles[index];
      node.visible = Boolean(point);
      if (point) node.position.fromArray(point);
    });
  }

  return {
    setTask(task, frame) {
      if (props) {
        const materials = new Set();
        props.objects.traverse(node => {
          node.geometry?.dispose();
          if (node.material) materials.add(node.material);
        });
        materials.forEach(paint => paint.dispose());
        props.objects.removeFromParent();
      }
      props = propsFor(task);
      scene.add(props.objects);
      this.showStage(frame);
    },
    showStage(frame) {
      lastFrame = -1;
      updateRobot(frame);
      for (const item of [trial.root, goal.root, candidates, measured]) item.visible = false;
      render();
    },
    showTrial(trace, count, pose, finger) {
      trial.root.visible = goal.root.visible = candidates.visible = true;
      goal.set(pose, finger);
      trial.set(trace[count - 1].slice(2), finger);
      updateLine(candidates, trace.slice(0, count).map(sample => sample.slice(2, 5)));
      render();
    },
    beginExecution(pose, finger) {
      lastFrame = -1;
      trial.root.visible = candidates.visible = false;
      goal.root.visible = measured.visible = true;
      goal.set(pose, finger);
    },
    execute(frames, start, index) {
      if (lastFrame === index) return;
      lastFrame = index;
      updateRobot(frames[index]);
      updateLine(measured, frames.slice(start, index + 1).map(frame => frame.gripper.slice(0, 3)));
      render();
    },
  };
}
