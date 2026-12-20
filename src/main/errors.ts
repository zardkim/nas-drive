const SYSTEM: Record<string, string> = {
  ECONNREFUSED: 'NAS가 연결을 거부했습니다. 주소와 포트를 확인하세요',
  ENOTFOUND: 'NAS 주소를 찾을 수 없습니다',
  EAI_AGAIN: 'NAS 주소를 찾을 수 없습니다',
  ETIMEDOUT: 'NAS가 응답하지 않습니다',
  EHOSTUNREACH: 'NAS에 닿을 수 없습니다. 네트워크를 확인하세요',
  ENETUNREACH: 'NAS에 닿을 수 없습니다. 네트워크를 확인하세요',
  ENETDOWN: '네트워크가 끊겼습니다',
  ECONNRESET: 'NAS와의 연결이 끊겼습니다',
  EPIPE: 'NAS와의 연결이 끊겼습니다',
  EPROTO: 'HTTPS 포트가 아닌 것 같습니다. 포트를 확인하세요',
  ERR_SSL_WRONG_VERSION_NUMBER: 'HTTPS 포트가 아닌 것 같습니다. 포트를 확인하세요',
  ERR_SSL_PACKET_LENGTH_TOO_LONG: 'HTTPS 포트가 아닌 것 같습니다. 포트를 확인하세요',
  ENOSPC: '이 컴퓨터에 남은 공간이 없습니다',
  EACCES: '이 컴퓨터의 파일에 접근할 권한이 없습니다',
  EPERM: '이 컴퓨터의 파일에 접근할 권한이 없습니다',
  ENOENT: '이 컴퓨터에서 파일을 찾을 수 없습니다',
  EEXIST: '이 컴퓨터에 같은 이름이 이미 있습니다',
  EBUSY: '다른 프로그램이 파일을 쓰고 있습니다',
}
export function message(e: unknown): string {
  const x = e as { code?: unknown; message?: string }
  if (typeof x?.code === 'string' && SYSTEM[x.code]) return SYSTEM[x.code]!
  return x?.message || '알 수 없는 오류가 났습니다'
}
