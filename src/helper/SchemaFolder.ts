function isNumeric(str: string): boolean {
  return /^\d+$/.test(str);
}

// "010_data" -> "data": only a numeric first segment followed by "_" is removed.
// Shared by the connection user resolution and the project mode inference, so both see the same schema name.
export function stripNumericPrefix(name: string): string {
  const parts = name.split("_");
  return parts.length > 1 && isNumeric(parts[0]) ? parts.slice(1).join("_") : name;
}
