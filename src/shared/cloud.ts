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
export const isCloud = (x: unknown): x is CloudKind => typeof x === 'string' && Object.hasOwn(CLOUDS, x)
/** 브라우저가 로그인을 마치고 돌아올 주소. 서비스에 등록할 때 이 값을 쓴다 */
export const REDIRECT_PORT = 53980
export const REDIRECT = `http://localhost:${REDIRECT_PORT}/`
