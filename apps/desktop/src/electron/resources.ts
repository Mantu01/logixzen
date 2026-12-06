import { net } from "electron";
import { errorMessage } from "../shared/format";
import {
  isOfficialResourceFile,
  PACK_BASE_URL,
} from "../shared/resources";

const FETCH_TIMEOUT_MS = 30000;

export async function fetchOfficialResource(file: unknown): Promise<string> {
  if (!isOfficialResourceFile(file)) {
    throw new Error("Invalid official GitHub resource file.");
  }
  const url = `${PACK_BASE_URL}/${file}`;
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
        `Timed out downloading ${file} from GitHub. Check your internet connection or import a local file.`,
      );
    }
    throw new Error(
      `Could not download ${file} from GitHub: ${detail}. Check your internet connection or import a local file.`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `Could not download ${file} from GitHub (HTTP ${response.status}). Check your connection or import a local file.`,
    );
  }

  const text = await response.text();
  if (text.trim().length === 0) {
    throw new Error(`Downloaded ${file} was empty.`);
  }
  return text;
}
