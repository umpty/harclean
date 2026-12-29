type Rules = { readonly createScriptURL: (url: string) => string };
type Factory = { readonly createPolicy: (name: string, rules: Rules) => Rules };

declare global {
  interface Window {
    readonly trustedTypes?: Factory;
  }
}

/** The only script address that the page accepts is a blob of its own origin, which inherits the policy of the page. */
export function ownBlob(origin: string): Rules {
  return {
    createScriptURL: (url) => {
      if (url.startsWith(`blob:${origin}/`)) {
        return url;
      }
      throw new TypeError('the page runs scripts only from its own blobs');
    },
  };
}

/** A browser without trusted types takes the address as it is. */
export function policy(factory: Factory | undefined, origin: string): Rules | undefined {
  return factory?.createPolicy('default', ownBlob(origin));
}

export const installed: Rules | undefined = policy(window.trustedTypes, location.origin);
