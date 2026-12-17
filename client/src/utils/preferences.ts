// Read preferences saved under the previous brand until they are next updated.
export function readPreference(key: string) {
  return localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^vinee:/, 'not-miro:'));
}
