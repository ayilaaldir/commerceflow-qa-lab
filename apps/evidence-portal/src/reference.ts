import { z } from "zod";
const text = z.string().min(1);
const catalog = z.object({
  tests: z.array(
    z.object({ id: text, description: text, expected: text, feature: text }),
  ),
  defects: z.array(
    z.object({
      id: text,
      title: text,
      classification: text,
      requirements: z.array(text),
      tests: z.array(text),
      severity: text,
      expected: text,
      actual: text,
      rootCause: text,
      correction: text,
    }),
  ),
});
const operation = z.object({
  summary: text,
  security: z.array(z.record(text, z.array(text))),
  responses: z.record(text, z.unknown()),
});
const openApi = z.object({
  paths: z.record(text, z.record(text, operation)),
  servers: z.array(z.object({ url: text })),
});
export type Catalog = z.infer<typeof catalog>;
export type TestMetadata = Catalog["tests"][number];
export type OpenApi = z.infer<typeof openApi>;

export async function loadReference(base: URL, signal: AbortSignal) {
  async function read<T>(file: string, schema: z.ZodType<T>) {
    try {
      const response = await fetch(new URL(file, base), {
        credentials: "omit",
        redirect: "error",
        signal,
      });
      if (!response.ok) return null;
      return schema.parse(await response.json());
    } catch {
      return null;
    }
  }
  const [metadata, spec] = await Promise.all([
    read("catalog.json", catalog),
    read("openapi.json", openApi),
  ]);
  return { metadata, spec };
}
