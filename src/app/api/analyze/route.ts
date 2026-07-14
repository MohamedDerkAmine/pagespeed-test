import {
  InputError,
  normalizeTargetUrl,
  runPageSpeedBatch,
  validateRunCount,
  validateStrategy,
} from "@/lib/page-speed";

export const maxDuration = 300;

const MAX_BODY_BYTES = 4_096;

type AnalyzeBody = {
  url?: unknown;
  runs?: unknown;
  strategy?: unknown;
};

function isAnalyzeBody(value: unknown): value is AnalyzeBody {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  try {
    const contentLength = Number(request.headers.get("content-length") ?? 0);

    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return errorResponse("REQUEST_TOO_LARGE", "The request body is too large.", 413);
    }

    const body: unknown = await request.json();

    if (!isAnalyzeBody(body)) {
      throw new InputError("Send a JSON object with url, runs, and strategy.");
    }

    const url = normalizeTargetUrl(body.url);
    const runs = validateRunCount(body.runs);
    const strategy = validateStrategy(body.strategy);
    const apiKey = process.env.PAGESPEED_API_KEY?.trim() || undefined;
    const result = await runPageSpeedBatch({ apiKey, runs, strategy, url });

    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return errorResponse("INVALID_JSON", "The request body must be valid JSON.", 400);
    }

    if (error instanceof InputError) {
      return errorResponse("INVALID_INPUT", error.message, 400);
    }

    console.error("PageSpeed batch failed", error);
    return errorResponse(
      "INTERNAL_ERROR",
      "The batch could not be completed. Please try again.",
      500,
    );
  }
}

function errorResponse(code: string, message: string, status: number) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
