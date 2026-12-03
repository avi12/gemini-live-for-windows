import type { MessagePort } from "node:worker_threads";

import { auditAccessibility } from "winui-svelte/accessibility/audit";

import { PillPart, windowRootOf } from "@/ui/window/places.svelte.ts";

import { AUDIT_REQUEST } from "./audit-request.ts";

// Dev and test only (the production bundle never imports this): answers each "audit" message from
// the dev runner with the findings over the pill window's laid-out visual tree
export function serveAudit(port: MessagePort) {
  port.on("message", message => {
    if (message !== AUDIT_REQUEST) {
      return;
    }

    const root = windowRootOf(PillPart.ROOT);
    if (root === undefined) {
      port.postMessage({
        isReady: false,
        findings: []
      });
      return;
    }

    port.postMessage({
      isReady: true,
      findings: auditAccessibility(root).map(({ ruleId, path, message: text }) => ({
        ruleId,
        path,
        message: text
      }))
    });
  });
}
