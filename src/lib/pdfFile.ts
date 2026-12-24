/** Long files come in parts, because the host refuses answers above 4.5 MB. */
export async function fetchPdf(
  url: string,
  onProgress?: (share: number) => void,
  signal?: AbortSignal
): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  let received = 0;
  let size = 0;
  do {
    const bytes = await fetchPart(`${url}${url.includes("?") ? "&" : "?"}part=${parts.length}`, signal);
    if (bytes.body.length === 0) throw new Error("The file stopped before its end. Try again.");
    parts.push(bytes.body);
    received += bytes.body.length;
    size = bytes.size || received;
    onProgress?.(Math.min(1, received / size));
  } while (received < size);

  const whole = new Uint8Array(received);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

class ServerSaidNo extends Error {}

/** A slow connection drops now and then, so each part gets a second try. */
async function fetchPart(url: string, signal?: AbortSignal): Promise<{ body: Uint8Array; size: number }> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { credentials: "include", signal });
      if (!res.ok) {
        const answer = await res.json().catch(() => null);
        const words = answer?.detail || answer?.message;
        const message = typeof words === "string" ? words : "The file could not be loaded. Try again in a moment.";
        throw res.status >= 500 ? new Error(message) : new ServerSaidNo(message);
      }
      return { body: new Uint8Array(await res.arrayBuffer()), size: Number(res.headers.get("X-File-Size")) || 0 };
    } catch (err) {
      if (signal?.aborted || err instanceof ServerSaidNo || attempt >= 2) {
        throw err instanceof TypeError ? new Error("The connection dropped. Check your internet and try again.") : err;
      }
    }
  }
}
