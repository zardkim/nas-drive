// 연결할 수 있는 클라우드. 개인 계정만 쓴다
export type CloudKind = 'onedrive'
export const CLOUDS: Record<CloudKind, { name: string; /** 앱을 등록한 곳 */ console: string; /** 비밀키도 넣어야 한다 */ secret: boolean }> = {
  onedrive: { name: 'OneDrive', console: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', secret: false },
}
export const isCloud = (x: unknown): x is CloudKind => typeof x === 'string' && Object.hasOwn(CLOUDS, x)
/** 브라우저가 로그인을 마치고 돌아올 주소. 서비스에 등록할 때 이 값을 쓴다 */
export const REDIRECT_PORT = 53980
export const REDIRECT = `http://localhost:${REDIRECT_PORT}/`
