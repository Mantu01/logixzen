import { net } from "electron";
import { errorMessage } from "../shared/format";
import {
  isOfficialResourceKind,
  OFFICIAL_RESOURCE_FILES,
  PACK_BASE_URL,
} from "../shared/resources";

const FETCH_TIMEOUT_MS = 30000;

export async function fetchOfficialResource(kind: unknown): Promise<string> {
  if (!isOfficialResourceKind(kind)) {
    throw new Error("Invalid resource pack kind.");
  }
  const fileName = OFFICIAL_RESOURCE_FILES[kind];
  const url = `${PACK_BASE_URL}/${fileName}`;
  const fetcher =
    typeof net?.fetch === "function" ? net.fetch.bind(net) : fetch;

  let response: Response;
  try {
    response = await fetcher(url, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const detail = errorMessage(error);
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error(
        `Timed out downloading ${fileName}. Check your internet connection or import a local file.`,
      );
    }
    throw new Error(
      `Could not download ${fileName}: ${detail}. Check your internet connection or import a local file.`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `Could not download ${fileName} (HTTP ${response.status}). Check your connection or import a local file.`,
    );
  }

  const text = await response.text();
  if (text.trim().length === 0) {
    throw new Error(`Downloaded ${fileName} was empty.`);
  }
  return text;
}
