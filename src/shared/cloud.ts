// 연결할 수 있는 클라우드. 개인 계정만 쓴다. 각 서비스에 사용자가 직접 등록한 앱으로 로그인한다
export type CloudKind = 'onedrive' | 'google' | 'dropbox' | 'box'
export type CloudInfo = {
  name: string
  /** 클라이언트 ID를 앱 키라고 부른다 */
  appKey?: boolean
  /** 비밀키도 넣어야 한다 */
  secret: boolean
}
/** 화면에 보이는 순서 */
export const CLOUDS: Record<CloudKind, CloudInfo> = {
  onedrive: { name: 'OneDrive', secret: false },
  google: { name: 'Google Drive', secret: true },
  dropbox: { name: 'Dropbox', appKey: true, secret: false },
  box: { name: 'Box', secret: true },
}
/** 도움말에서 여는 등록 화면. 이 주소만 연다 */
export const SETUP_LINKS = {
  'entra-apps': 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  'azure-apps': 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  'google-project': 'https://console.cloud.google.com/projectcreate',
  'google-drive-api': 'https://console.cloud.google.com/apis/library/drive.googleapis.com',
  'google-branding': 'https://console.cloud.google.com/auth/branding',
  'google-audience': 'https://console.cloud.google.com/auth/audience',
  'google-clients': 'https://console.cloud.google.com/auth/clients',
  'dropbox-create': 'https://www.dropbox.com/developers/apps/create',
  'dropbox-apps': 'https://www.dropbox.com/developers/apps',
  'box-signup': 'https://account.box.com/signup/developer',
  'box-console': 'https://app.box.com/developers/console',
} as const
export type SetupLink = keyof typeof SETUP_LINKS
export const isSetupLink = (x: unknown): x is SetupLink => typeof x === 'string' && Object.hasOwn(SETUP_LINKS, x)
export const isCloud = (x: unknown): x is CloudKind => typeof x === 'string' && Object.hasOwn(CLOUDS, x)
/** 브라우저가 로그인을 마치고 돌아올 주소. 서비스에 등록할 때 이 값을 쓴다 */
export const REDIRECT_PORT = 53980
export const REDIRECT = `http://localhost:${REDIRECT_PORT}/`

/** Google Cloud에서 받은 client_secret_*.json. 데스크톱 앱(installed)이나 웹(web) 클라이언트를 읽는다 */
export function googleClient(text: string): { clientId: string; clientSecret: string } | undefined {
  try {
    const j = JSON.parse(text) as Record<string, { client_id?: unknown; client_secret?: unknown } | undefined>
    const c = j.installed ?? j.web
    if (typeof c?.client_id !== 'string' || typeof c.client_secret !== 'string') return undefined
    const [clientId, clientSecret] = [c.client_id.trim(), c.client_secret.trim()]
    return clientId.endsWith('.apps.googleusercontent.com') && clientSecret ? { clientId, clientSecret } : undefined
  } catch {
    return undefined
  }
}
