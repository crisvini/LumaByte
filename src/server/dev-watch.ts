export function isSuccessfulTypeScriptBuild(line: string): boolean {
  return /\bFound 0 errors?\./.test(line);
}
