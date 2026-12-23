import { z } from "zod";

export const documentCategorySchema = z.enum(["receipt", "tax_report"]);
export type DocumentCategory = z.infer<typeof documentCategorySchema>;

/** What a `tax_report` document is. Receipts have none (null). */
export const documentKindSchema = z.enum(["annual_tax_report", "other"]);
export type DocumentKind = z.infer<typeof documentKindSchema>;

export const documentUploadFieldsSchema = z.object({
  category: documentCategorySchema.default("tax_report"),
  taxYear: z.coerce.number().int().min(1990).max(2100).optional(),
  portfolioId: z.string().uuid(),
  /** Ignored for `category = receipt`, which stores no kind. */
  kind: documentKindSchema.default("annual_tax_report"),
});
export type DocumentUploadFields = z.infer<typeof documentUploadFieldsSchema>;

export const documentListQuerySchema = z.object({
  category: documentCategorySchema.optional(),
  portfolioId: z.string().uuid().optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
});
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;

/** `PATCH /documents/:id`: file a stored document under another depot, tax year and/or kind. */
export const documentUpdateSchema = z
  .object({
    taxYear: z.number().int().min(1990).max(2100).nullable().optional(),
    portfolioId: z.string().uuid().optional(),
    kind: documentKindSchema.optional(),
  })
  .strict()
  .refine((v) => v.taxYear !== undefined || v.portfolioId !== undefined || v.kind !== undefined, {
    message: "taxYear, portfolioId or kind required",
  });
export type DocumentUpdate = z.infer<typeof documentUpdateSchema>;
