type Rules = { readonly createScriptURL: (url: string) => string };
type Factory = { readonly createPolicy: (name: string, rules: Rules) => Rules };

declare global {
  interface Window {
    readonly trustedTypes?: Factory;
  }
}

const rules: Rules = { createScriptURL: (url) => url };

/** A browser without trusted types takes the address as it is. */
export function policy(factory: Factory | undefined): Rules {
  return factory?.createPolicy('harclean', rules) ?? rules;
}

export const trusted: Rules = policy(window.trustedTypes);
