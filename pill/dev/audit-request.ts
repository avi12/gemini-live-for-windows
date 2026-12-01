import { z } from "@gemini-live/protocol/zod";

export const AUDIT_REQUEST = "audit";

const findingSchema = z.object({
  ruleId: z.string(),
  path: z.string(),
  message: z.string()
});

// What the pill window answers an audit request with
export const auditAnswerSchema = z.object({
  isReady: z.boolean(),
  findings: z.array(findingSchema)
});

export const auditResultsSchema = z.array(
  z.object({
    scenario: z.string(),
    findings: z.array(findingSchema)
  })
);
