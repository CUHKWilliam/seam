const partLiteral = name => "'" + name.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";

export function centroidBinding(variable, part) {
  return `${variable} = get_centroid(get_pc(${partLiteral(part)}))`;
}

export function rotationBinding(part) {
  return `axis_pc = get_pc(${partLiteral(part)})\n# rotate_cost uses its principal axis and centroid.`;
}
