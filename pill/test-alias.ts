import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

import { SRC_ALIAS } from "./alias.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const alias = SRC_ALIAS.find(({ find }) => find.test(specifier));
    if (!alias) {
      return nextResolve(specifier, context);
    }

    return nextResolve(pathToFileURL(specifier.replace(alias.find, alias.replacement)).href, context);
  }
});
