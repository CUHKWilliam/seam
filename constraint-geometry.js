const partLiteral = name => "'" + name.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";

export function centroidBinding(variable, part) {
  return `${variable} = get_centroid(get_pc(${partLiteral(part)}))`;
}
