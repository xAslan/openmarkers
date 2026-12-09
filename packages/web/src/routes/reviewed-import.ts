import {
  applyReviewedImport,
  previewStoredImport,
} from "@openmarkers/db/src/import-service";
import { z } from "zod";

import { error, isResponse, json, parseBody } from "./_shared";

const requestSchema = z.object({
  profileId: z.number().int().positive(),
  format: z.enum(["history", "provider", "csv", "native"]),
  input: z.unknown(),
  sourceName: z.string().min(1).max(200),
  mappings: z.record(z.string().max(200), z.string().max(200)).optional(),
});
export async function handleImportPreview(
  req: Request,
  auth: { userId: string },
) {
  const body = await parseBody(req, requestSchema);
  if (isResponse(body)) return body;
  try {
    return json(
      await previewStoredImport(auth.userId, { ...body, input: body.input }),
    );
  } catch {
    return error(
      "Could not preview import. Check the selected profile and database availability.",
      400,
    );
  }
}
export async function handleImportApply(
  req: Request,
  auth: { userId: string },
) {
  const body = await parseBody(
    req,
    requestSchema.extend({
      reviewedHash: z.string().regex(/^[a-f0-9]{64}$/),
      confirmed: z.literal(true),
    }),
  );
  if (isResponse(body)) return body;
  const { reviewedHash, confirmed: _confirmed, ...request } = body;
  try {
    return json(
      await applyReviewedImport(
        auth.userId,
        { ...request, input: request.input },
        reviewedHash,
      ),
    );
  } catch {
    return error(
      "Import was not applied. Refresh the preview and resolve conflicts; no partial changes were saved.",
      409,
    );
  }
}
