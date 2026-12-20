// NAS의 텍스트 파일을 앞부분만 읽는다. 보기 화면과 정보 창이 같이 쓴다.
/** 오래된 한글 텍스트는 UTF-8이 아닌 경우가 많다 */
export function decodeText(b: Uint8Array, cut: boolean): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try {
    // 잘린 파일은 마지막 글자가 깨질 수 있어 오류로 보지 않는다
    return new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: cut })
  } catch {
    return new TextDecoder('euc-kr').decode(b)
  }
}

/** 일부만 달라는 요청을 NAS가 무시해도 limit까지만 읽고 끊는다 */
export async function readHead(url: string, total: number, limit: number, signal?: AbortSignal): Promise<string> {
  const stop = new AbortController()
  const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal, headers: total > limit ? { Range: `bytes=0-${limit - 1}` } : {} })
  if (!r.ok) throw new Error(await r.text())
  const parts: Uint8Array[] = []
  let n = 0
  for (const reader = r.body!.getReader(); n < limit;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    n += value.length
  }
  const all = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer())
  stop.abort()
  return decodeText(all.subarray(0, limit), total > limit)
}
