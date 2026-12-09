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

async function loadRobotModel() {
  const response = await fetch(new URL('./ur5e-meshes.json', import.meta.url));
  if (!response.ok) throw new Error('UR5e visual meshes could not be loaded.');
  const parts = await response.json();
  const links = Array.from({ length: 7 }, () => new THREE.Group());
  for (const part of parts) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(
      part.vertices.map(value => value * .003), 3));
    geometry.setIndex(part.triangles);
    geometry.computeVertexNormals();
    const paint = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(...part.color, THREE.SRGBColorSpace),
      metalness: .22,
      roughness: .42,
    });
    links[part.link].add(new THREE.Mesh(geometry, paint));
  }
  return links;
}

function measuredRobotPose(meshes, points) {
  // Recover link axes from the measured MuJoCo body origins and UR5e MJCF offsets.
  const delta = (from, to) => new THREE.Vector3().subVectors(points[to], points[from]);
  const shoulderY = delta(1, 2).normalize();
  const upperZ = delta(2, 3).addScaledVector(shoulderY, .131).normalize();
  const wristZ = delta(5, 6).normalize();
  const toolY = delta(6, 7).normalize();
  const axes = [
    [new THREE.Vector3(0, 1, 0), up],
    [shoulderY, up],
    [shoulderY, upperZ],
    [shoulderY, delta(3, 4).normalize()],
    [delta(4, 5).normalize(), wristZ],
    [toolY, wristZ],
    [toolY, wristZ],
  ];
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < meshes.length; i++) {
    const [y, z] = axes[i];
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    matrix.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y).normalize());
    meshes[i].position.copy(points[i]);
    meshes[i].quaternion.setFromRotationMatrix(matrix);
  }
}

export async function createTrajectoryView(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x0b131b);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.domElement.setAttribute('aria-label','Three-dimensional optimization and measured execution. Drag to orbit.');
  renderer.domElement.setAttribute('role','img');
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(37, 1, .02, 12);
  camera.up.copy(up);
  camera.position.set(1.40, -1.76, 1.92);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(-.17, 0, .88);
  controls.minDistance = .65;
  controls.maxDistance = 3.5;
  controls.maxPolarAngle = Math.PI * .51;
  controls.update();
  const ambient = new THREE.HemisphereLight(0xdceeff, 0x536270, 2.0);
  const key = new THREE.DirectionalLight(0xfff2df, 2.0);
  key.position.set(.6, -.4, 2);
  scene.add(ambient, key);
  scene.add(box([.8, .8, .05], [0, 0, .775], material(0x433b34)));
  const standPaint = material(0x354753);
  for (const x of [-.34, .34]) {
    for (const y of [-.34, .34]) scene.add(box([.045, .045, .75], [x, y, .375], standPaint));
  }
  const mount = cylinder(.075, .075, 1, standPaint);
  const mountFoot = cylinder(.125, .125, .035, standPaint);
  scene.add(mount, mountFoot);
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
  const robotModel = await loadRobotModel().catch(() => null);
  if (robotModel) {
    scene.add(...robotModel);
    host.dataset.robotModel = 'ur5e-visual-meshes';
  } else {
    scene.add(...joints, ...links);
    host.dataset.robotModel = 'simplified';
  }
  const actual = gripper(colors.robot);
  const coupler = new THREE.Mesh(new THREE.CylinderGeometry(.025, .029, 1, 24), jointPaint);
  coupler.visible = Boolean(robotModel);
  scene.add(coupler);
  const trial = gripper(colors.candidate, .54);
  const goal = gripper(colors.goal, .38);
  const candidates = line(colors.candidate);
  const measured = line(colors.measured);
  scene.add(actual.root, trial.root, goal.root, candidates, measured);
  const centerMarker = new THREE.SphereGeometry(.008, 14, 10);
  const lidCenter = new THREE.Mesh(centerMarker, new THREE.MeshBasicMaterial({ color: 0xff2984, depthTest: false }));
  const openingCenter = new THREE.Mesh(centerMarker, new THREE.MeshBasicMaterial({ color: 0xffba00, depthTest: false }));
  const centerLine = line(0xffffff);
  centerLine.material.depthTest = false;
  const centerPositions = new THREE.Float32BufferAttribute(new Float32Array(6), 3);
  centerLine.geometry.setAttribute('position', centerPositions);
  centerLine.frustumCulled = false;
  centerLine.renderOrder = 2;
  lidCenter.renderOrder = openingCenter.renderOrder = 3;
  const alignmentGuide = new THREE.Group();
  alignmentGuide.add(centerLine, lidCenter, openingCenter);
  alignmentGuide.visible = false;
  scene.add(alignmentGuide);
  for (const item of [trial.root, goal.root, candidates, measured]) item.visible = false;
  const particleGeo = new THREE.SphereGeometry(.0065, 10, 7);
  const particlePaint = material(0x409de9);
  const particles = Array.from({length: 9}, () => new THREE.Mesh(particleGeo, particlePaint));
  scene.add(...particles);
  let props;
  let lastFrame = -1;
  const direction = new THREE.Vector3();
  const flange = new THREE.Vector3();
  const gripperHousing = new THREE.Vector3();

  function span(node, a, b) {
    direction.subVectors(b, a);
    node.position.copy(a).lerp(b, .5);
    node.scale.y = direction.length();
    if (node.scale.y > 1e-5) node.quaternion.setFromUnitVectors(cylinderAxis, direction.normalize());
  }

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
    const base = joints[0].position;
    mount.position.set(base.x, base.y, base.z / 2);
    mount.scale.y = base.z;
    mountFoot.position.set(base.x, base.y, .018);
    actual.set(frame.gripper, frame.fingers);
    if (robotModel) {
      measuredRobotPose(robotModel, joints.map(node => node.position));
      flange.copy(joints[6].position).lerp(joints[7].position, .75);
      actual.root.localToWorld(gripperHousing.set(0, 0, -.048));
      span(coupler, flange, gripperHousing);
    } else {
      links.forEach((node, index) => span(node, joints[index].position, joints[index + 1].position));
    }
    for (const [node, pose] of [[props.moving, frame.object], [props.target, frame.receptacle]]) {
      node.position.fromArray(pose);
      node.quaternion.fromArray(pose, 3).normalize();
    }
    if (alignmentGuide.visible) {
      lidCenter.position.fromArray(frame.object);
      const lid = lidCenter.position;
      const opening = openingCenter.position;
      centerPositions.setXYZ(0, lid.x, lid.y, lid.z);
      centerPositions.setXYZ(1, opening.x, opening.y, opening.z);
      centerPositions.needsUpdate = true;
    }
    particles.forEach((node, index) => {
      const point = frame.particles[index];
      node.visible = Boolean(point);
      if (point) node.position.fromArray(point);
    });
  }

  return {
    setAlignmentTarget(point) {
      alignmentGuide.visible = Boolean(point);
      if (point) openingCenter.position.fromArray(point);
    },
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
