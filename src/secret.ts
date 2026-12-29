const sensitiveNames =
  /auth|token|secret|passw|pass$|key|cookie|session|sig|bearer|credential|jwt|code|next|csrf|xsrf|sid$/i;

/** Whether a value that would be kept looks like a secret. This is a hint for the person, never a reason to keep or to hide. */
export function looksSecret(name: string, value: string): boolean {
  if (value === '') {
    return false;
  }
  if (
    /^(bearer|basic|digest|negotiate|ntlm) /i.test(value) ||
    /^eyJ[\w-]+\.[\w-]+/.test(value) ||
    /^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(value)
  ) {
    return true;
  }
  const classes = [/[a-z]/, /[A-Z]/, /\d/].filter((pattern) => pattern.test(value)).length;
  if (value.length >= 20 && classes >= 2 && !/\s/.test(value)) {
    return true;
  }
  return sensitiveNames.test(name) && value.length >= 6 && classes >= 2;
}
