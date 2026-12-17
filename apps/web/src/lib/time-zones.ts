/** Options for a time zone picker: UTC and the current zone first (Intl's list omits UTC and aliases), each once. */
export const zoneList = (current: string, supported: string[]): string[] => [...new Set(["UTC", current, ...supported])];
