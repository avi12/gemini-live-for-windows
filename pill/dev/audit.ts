import { MessageChannel } from "node:worker_threads";

import type { z } from "@gemini-live/protocol/zod";
import { initWindowsAppSdk } from "winui-svelte/bootstrap";
import { createMessagePortTransport } from "winui-svelte/state/host";

import type { auditResultsSchema } from "./audit-request.ts";
import { AUDIT_REQUEST, auditAnswerSchema } from "./audit-request.ts";
import { startDevWindow } from "./dev-window.ts";
import { serveMockView } from "./mock-host.ts";
import type { ScenarioName } from "./scenario-views.ts";
import { SCENARIO_ORDER } from "./scenarios.ts";

const WINDOWS_APP_SDK_MAJOR = 2;
const WINDOWS_APP_SDK_MINOR = 2;
const SETTLE_MILLISECONDS = 2500;
const ATTEMPTS = 20;

function pause(milliseconds: number) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

// Opens the pill's real window over the mock host, shows each scenario in turn and returns the
// accessibility findings over its laid-out tree. Dev and test only; the window ends with the
// process, which a caller ends once it has the results.
export async function auditScenarios(scenarios: readonly ScenarioName[] = SCENARIO_ORDER) {
  initWindowsAppSdk({
    major: WINDOWS_APP_SDK_MAJOR,
    minor: WINDOWS_APP_SDK_MINOR
  });
  const link = new MessageChannel();
  const [first] = scenarios;
  if (first === undefined) {
    return [];
  }

  const host = serveMockView({
    transport: createMessagePortTransport({ port: link.port1 }),
    scenario: first
  });
  const { worker } = await startDevWindow({
    port: link.port2,
    isFakeCapture: true,
    isAudit: true
  });
  const answers: unknown[] = [];
  worker.on("message", message => answers.push(message));

  async function auditNow() {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      answers.length = 0;
      worker.postMessage(AUDIT_REQUEST);
      await pause(SETTLE_MILLISECONDS);
      const answer = auditAnswerSchema.safeParse(answers.at(-1));
      const isReady = answer.success && answer.data.isReady;
      if (isReady) {
        return answer.data.findings;
      }
    }

    throw new Error("the pill window never answered the audit");
  }

  const results: z.infer<typeof auditResultsSchema> = [];
  for (const scenario of scenarios) {
    host.show(scenario);
    await pause(SETTLE_MILLISECONDS);
    results.push({
      scenario,
      findings: await auditNow()
    });
  }

  return results;
}

const IS_MAIN = process.argv[1] === import.meta.filename;
if (IS_MAIN) {
  const results = await auditScenarios();
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  process.exit(0);
}
