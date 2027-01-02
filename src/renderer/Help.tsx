import { useState, type ReactNode } from 'react'
import { CLOUDS, REDIRECT, SETUP_LINKS, type CloudKind, type SetupLink } from '../shared/cloud.ts'
import { getLang, t } from '../shared/i18n.ts'
import { Icon, type IconName } from './icons.tsx'
import { PagesDialog, withCopy } from './ui.tsx'

const mac = window.nas.platform === 'darwin'
// 화면은 시험과 같은 자료로 다시 찍는다 (npm run screenshots). README와 위키도 같은 그림을 쓴다
const IMAGES = import.meta.glob<string>('../../docs/images/*.png', { eager: true, query: '?url', import: 'default' })

const PAGES = { start: '시작하기', cloud: '클라우드 연결', onedrive: '', google: '', dropbox: '', box: '', screen: '화면 구성', tools: '도구 모음', files: '파일 작업', find: '즐겨찾기와 찾기', view: '보기와 미리보기', jobs: '전송 목록', settings: '설정', keys: '단축키', trouble: '문제 해결' }
const PAGE_ICON: Record<keyof typeof PAGES, IconName> = { start: 'plus', cloud: 'cloud', onedrive: 'cloud', google: 'cloud', dropbox: 'cloud', box: 'cloud', screen: 'panel', tools: 'tiles', files: 'files', find: 'search', view: 'eye', jobs: 'download', settings: 'settings', keys: 'click', trouble: 'pulse' }
export type HelpPageName = keyof typeof PAGES
type Page = HelpPageName
/** 이름이 없는 장은 클라우드 서비스의 등록 방법이다 */
const pageLabel = (k: Page) => (PAGES[k] ? t(PAGES[k]) : CLOUDS[k as CloudKind].name)

function Shot({ name, alt }: { name: string; alt: string }) {
  const src = IMAGES[`../../docs/images/${name}-${getLang()}.png`]
  return src ? <figure><img src={src} alt={alt} /></figure> : null
}
/** 그림의 번호 순서대로 설명한다. 그림에 없는 것은 번호를 빼고 적는다 */
type Tool = [icon: IconName, name: string, text: string, keys?: string]
const Tools = ({ list, numbered = true }: { list: Tool[]; numbered?: boolean }) => (
  <table className="tools"><tbody>{list.map(([icon, name, text, keys], i) => (
    <tr key={name}>{numbered && <td className="no"><b>{i + 1}</b></td>}<td className="pic"><Icon name={icon} size={19} /></td><th scope="row">{name}</th><td>{text}{keys && <> <kbd>{keys}</kbd></>}</td></tr>
  ))}</tbody></table>
)
const Parts = ({ list }: { list: [string, string][] }) => <ol className="parts">{list.map(([name, text]) => <li key={name}><b>{name}</b><span>{text}</span></li>)}</ol>
/** 따라 하는 순서. 등록 화면을 바로 여는 단추가 붙을 수 있다 */
type Step = [name: string, text: string, ...links: SetupLink[]]
const LINK_NAME: Record<SetupLink, () => string> = {
  'entra-apps': () => t('Microsoft Entra 앱 등록'), 'azure-apps': () => t('Azure Portal 앱 등록'),
  'google-project': () => t('새 프로젝트'), 'google-drive-api': () => 'Google Drive API', 'google-branding': () => t('브랜딩'), 'google-audience': () => t('대상'), 'google-clients': () => t('클라이언트'),
  'dropbox-create': () => t('앱 만들기'), 'dropbox-apps': () => t('내 앱 목록'), 'box-signup': () => t('개발자 계정 만들기'), 'box-console': () => 'Box Developer Console',
}
/** 돌아올 주소는 눌러서 복사한다 */
const uri = (text: string) => withCopy(text, REDIRECT, t('눌러서 복사'), t('복사했습니다'))
const Steps = ({ list }: { list: Step[] }) => (
  <ol className="parts">{list.map(([name, text, ...links]) => (
    <li key={name}><b>{name}</b><span>{uri(text)}{links.length > 0 && <span className="golinks">{links.map((l) => <button key={l} type="button" data-tip={SETUP_LINKS[l]} onClick={() => void window.nas.openLink(l)}><Icon name="open" size={13} />{LINK_NAME[l]()}</button>)}</span>}</span></li>
  ))}</ol>
)
const List = ({ of }: { of: string[] }) => <ul>{of.map((x) => <li key={x}>{x}</li>)}</ul>
const K = (win: string, m: string) => (mac ? m : win)

export function HelpPage({ start = 'start', onLink, onClose }: { start?: Page; onLink: () => void; onClose: () => void }) {
  const [page, setPage] = useState<Page>(start)
  const content: Record<Page, () => ReactNode> = {
    start: () => <>
      <p>{t('여러 대의 Synology NAS와 내 컴퓨터를 한 창에서 탐색기나 Finder처럼 씁니다. DSM 7 이상이 필요합니다.')}</p>
      <h3>{t('NAS 추가하기')}</h3>
      <Shot name="connect" alt={t('드라이브 추가 창')} />
      <Parts list={[
        [t('드라이브 추가를 누릅니다'), t('왼쪽 목록의 맨 아래에 있습니다. 종류는 Synology NAS를 고릅니다.')],
        [t('연결 방식을 고릅니다'), t('https가 기본입니다. 포트를 열지 않았으면 QuickConnect를, 집이나 사무실 안에서만 쓰면 http를 고를 수 있습니다.')],
        [t('주소와 계정을 넣습니다'), t('브라우저에서 쓰던 DSM 주소를 그대로 붙여 넣어도 됩니다. 2단계 인증을 쓰면 OTP 사용을 켜세요.')],
        [t('연결을 누릅니다'), t('공인 인증서가 아니면 인증서를 확인하는 창이 나옵니다. 내 NAS가 맞을 때만 승인하세요.')],
      ]} />
      <p className="sub">{t('같은 네트워크의 NAS는 네트워크에서 NAS 찾기를 눌러 고르면 주소가 채워집니다. DSM의 파일 서비스 고급 설정에서 Bonjour 서비스 검색을 켜 두어야 보입니다.')}</p>
      <p className="sub">{t('비밀번호는 이 컴퓨터에 암호화해 저장하며, 등록한 NAS로만 보냅니다.')}</p>
    </>,
    cloud: () => <>
      <p>{t('OneDrive, Google Drive, Dropbox의 개인 계정과 Box의 개발자 계정을 NAS처럼 추가해 탐색하고, 올리고 받고, NAS나 내 컴퓨터와 서로 복사할 수 있습니다. 회사나 학교 계정은 쓸 수 없습니다.')}</p>
      <p>{uri(t('이 앱은 클라우드 회사에 등록된 앱이 아닙니다. 처음 한 번은 쓰려는 서비스에 내 앱을 직접 등록하고, 받은 값을 넣어야 합니다. 돌아올 주소(리디렉션 URI)는 모든 서비스에 http://localhost:53980/ 을 넣습니다.'))}</p>
      <h3>{t('서비스별 등록 방법')}</h3>
      <div className="links">{(Object.keys(CLOUDS) as CloudKind[]).map((k) => <button key={k} type="button" onClick={() => setPage(k)}><Icon name="cloud" size={14} />{CLOUDS[k].name}</button>)}</div>
      <h3>{t('클라우드 추가하기')}</h3>
      <Shot name="cloud" alt={t('드라이브 추가 창에서 클라우드를 고른 모습')} />
      <Parts list={[
        [t('드라이브 추가에서 클라우드를 고릅니다'), t('왼쪽 목록의 맨 아래에 있습니다. 클라우드를 고른 뒤 서비스를 고릅니다. 서비스 옆의 물음표를 누르면 그 서비스의 등록 방법이 열립니다.')],
        [t('등록한 앱의 값을 넣습니다'), t('같은 서비스의 계정을 또 추가할 때는 저절로 채워집니다.')],
        [t('브라우저로 로그인을 누릅니다'), t('기본 브라우저에서 로그인하고 권한을 허락하면 앱으로 돌아와 왼쪽 목록에 나타납니다.')],
      ]} />
      <List of={[
        t('비밀번호는 앱이 보지 않습니다. 로그인 뒤 받은 토큰과 비밀키만 이 컴퓨터에 암호화해 저장합니다.'),
        t('지운 파일은 각 서비스의 휴지통에서 되살릴 수 있습니다.'),
        t('OneDrive에서 공유받아 내 파일에 추가한 바로 가기와 개인 중요 보관소는 보이지 않습니다.'),
        t('Google 문서, 시트, 슬라이드는 Word, Excel, PowerPoint 파일로 바꿔 받습니다. 그 밖의 Google 양식 같은 것은 보이지 않습니다.'),
        t('NAS 설정을 내보낼 때 클라우드도 함께 넣습니다. 파일을 암호로 잠그면 로그인 정보도 넣어 다른 컴퓨터에서 다시 로그인하지 않아도 됩니다. 잠그지 않으면 다시 로그인하세요.'),
        t('OneDrive와 Box는 로그인 정보를 쓸 때마다 새것으로 바꿉니다. 내보낸 것을 다른 컴퓨터에서 쓰면 원래 컴퓨터에서는 다시 로그인해야 할 수 있습니다.'),
        t('로그인이 풀리면 목록에 로그인 필요가 나옵니다. 이름을 눌러 다시 로그인하세요.'),
        t('로그인하는 동안 앱이 이 컴퓨터의 53980 포트에서 브라우저가 돌아오기를 기다립니다. 다른 프로그램이 이 포트를 쓰고 있으면 로그인할 수 없습니다.'),
      ]} />
    </>,
    onedrive: () => <>
      <p>{t('Microsoft에 내 앱을 등록하고 클라이언트 ID를 받습니다. 비밀키는 필요 없습니다. 개인 Microsoft 계정(outlook.com, hotmail.com 등)으로 로그인합니다.')}</p>
      <Steps list={[
        [t('앱 등록 화면을 엽니다'), t('Microsoft Entra 관리 센터나 Azure Portal의 앱 등록 화면에서 새 등록을 누릅니다. 개인 계정으로 열리지 않으면 무료 Azure 계정을 먼저 만드세요.'), 'entra-apps', 'azure-apps'],
        [t('이름과 계정 유형을 정합니다'), t('이름은 NAS Drive처럼 아무것이나 넣습니다. 지원되는 계정 유형은 개인 Microsoft 계정만을 고릅니다.')],
        [t('돌아올 주소를 넣습니다'), t('리디렉션 URI에서 공용 클라이언트/네이티브(모바일 및 데스크톱)를 고르고 {0} 을 넣은 뒤 등록을 누릅니다.', REDIRECT)],
        [t('클라이언트 ID를 복사합니다'), t('개요에 있는 애플리케이션(클라이언트) ID입니다.')],
        [t('NAS Drive에 넣고 로그인합니다'), t('드라이브 추가에서 클라우드와 {0}을(를) 고르고, 복사한 값을 넣은 뒤 브라우저로 로그인을 누릅니다.', 'OneDrive')],
      ]} />
    </>,
    google: () => <>
      <p>{t('Google Cloud에 내 앱을 만들고 클라이언트 ID와 비밀키를 받습니다. 비용은 들지 않습니다.')}</p>
      <Steps list={[
        [t('프로젝트를 만듭니다'), t('Google Cloud Console에서 새 프로젝트를 만듭니다. 이름은 아무것이나 괜찮습니다.'), 'google-project'],
        [t('Drive API를 켭니다'), t('방금 만든 프로젝트가 선택된 상태에서 Google Drive API의 사용을 누릅니다.'), 'google-drive-api'],
        [t('앱 정보를 넣습니다'), t('Google 인증 플랫폼의 브랜딩에서 시작하기를 누르고, 앱 이름과 내 메일을 넣고, 대상은 외부를 고릅니다.'), 'google-branding'],
        [t('앱을 게시합니다'), t('대상 화면에서 앱 게시를 눌러 프로덕션으로 바꿉니다. 테스트 상태로 두면 7일마다 다시 로그인해야 합니다.'), 'google-audience'],
        [t('클라이언트를 만듭니다'), t('클라이언트 만들기에서 애플리케이션 유형을 데스크톱 앱으로 고르고 만듭니다. 돌아올 주소는 넣지 않습니다.'), 'google-clients'],
        [t('ID와 비밀키를 복사합니다'), t('만든 클라이언트의 클라이언트 ID와 클라이언트 보안 비밀번호를 복사합니다. JSON 다운로드를 눌러 받은 파일이 있으면, 드라이브 추가 창에서 그 파일을 골라 한 번에 넣을 수도 있습니다.')],
        [t('NAS Drive에 넣고 로그인합니다'), t('드라이브 추가에서 클라우드와 {0}을(를) 고르고, 복사한 값을 넣은 뒤 브라우저로 로그인을 누릅니다.', 'Google Drive')],
        [t('경고 화면이 나오면 계속합니다'), t('Google에서 확인하지 않은 앱이라는 화면이 나오면 고급을 누르고 앱 이름으로 이동(안전하지 않음)을 누릅니다. 내가 만든 앱이므로 괜찮습니다.')],
      ]} />
    </>,
    dropbox: () => <>
      <p>{t('Dropbox에 내 앱을 만들고 앱 키를 받습니다. App secret은 필요 없습니다.')}</p>
      <Steps list={[
        [t('앱을 만듭니다'), t('Scoped access와 Full Dropbox를 고르고 앱 이름을 넣은 뒤 Create app을 누릅니다. 이름은 다른 사람의 앱과 겹치지 않아야 합니다.'), 'dropbox-create'],
        [t('권한을 고릅니다'), t('Permissions 탭에서 files.metadata.read, files.content.read, files.content.write를 켜고 아래의 Submit을 누릅니다. 로그인하기 전에 해야 합니다.')],
        [t('돌아올 주소를 넣습니다'), t('Settings 탭의 Redirect URIs에 {0} 을 넣고 Add를 누릅니다.', REDIRECT)],
        [t('앱 키를 복사합니다'), t('Settings 탭의 App key입니다. 만든 앱은 언제든 앱 목록에서 다시 열 수 있습니다.'), 'dropbox-apps'],
        [t('NAS Drive에 넣고 로그인합니다'), t('드라이브 추가에서 클라우드와 {0}을(를) 고르고, 복사한 값을 넣은 뒤 브라우저로 로그인을 누릅니다.', 'Dropbox')],
      ]} />
    </>,
    box: () => <>
      <p>{t('Box는 개인 계정으로는 앱을 만들거나 로그인할 수 없습니다. 무료 개발자 계정을 만들고, 그 계정에 앱을 만들어 클라이언트 ID와 비밀키를 받습니다. NAS Drive에서도 이 개발자 계정으로 로그인하며, 개인 계정의 파일은 보이지 않습니다.')}</p>
      <Steps list={[
        [t('개발자 계정을 만듭니다'), t('이름, 메일, 비밀번호를 넣어 가입합니다. 개인 계정과 다른 메일을 써야 할 수 있습니다. 받은 메일에서 가입을 확인합니다.'), 'box-signup'],
        [t('앱을 만듭니다'), t('개발자 계정으로 로그인한 Developer Console의 새 앱 만들기에서 사용자 지정 앱을 고르고, 인증 방법은 사용자 인증(OAuth 2.0)을 고른 뒤 이름을 넣어 만듭니다.'), 'box-console'],
        [t('돌아올 주소를 넣습니다'), t('구성 탭의 OAuth 2.0 리디렉션 URI에 {0} 을 넣습니다.', REDIRECT)],
        [t('권한을 고릅니다'), t('애플리케이션 범위에서 Box에 저장된 모든 파일과 폴더 쓰기를 켜고 변경 사항 저장을 누릅니다.')],
        [t('클라이언트 ID와 비밀키를 복사합니다'), t('같은 구성 탭의 OAuth 2.0 자격 증명에 있습니다.')],
        [t('NAS Drive에 넣고 로그인합니다'), t('드라이브 추가에서 클라우드와 {0}을(를) 고르고, 복사한 값을 넣은 뒤 브라우저로 로그인을 누릅니다.', 'Box')],
        [t('개발자 계정으로 로그인합니다'), t('브라우저에 Box 로그인 화면이 나오면 개인 계정이 아닌 개발자 계정으로 로그인합니다. 이미 개인 계정으로 로그인돼 있으면 로그아웃하고 다시 하세요.')],
      ]} />
    </>,
    screen: () => <>
      <Shot name="screen" alt={t('번호를 붙인 전체 화면')} />
      <Parts list={[
        [t('탭'), t('NAS와 폴더마다 따로 열립니다. 배경색은 그 NAS에 정한 색입니다.')],
        [t('주소 줄'), t('이동, 새로 고침, 즐겨찾기, 현재 위치, 검색이 있습니다.')],
        [t('NAS 목록'), t('NAS와 내 컴퓨터의 폴더를 펼쳐 봅니다. 이름을 우클릭하면 다시 연결하거나 연결 정보를 고칠 수 있습니다.')],
        [t('작업 도구'), t('새 폴더, 업로드, 다운로드 같은 파일 작업과 보기 방식이 있습니다.')],
        [t('파일 목록'), t('제목을 누르면 정렬이 바뀝니다. 컴퓨터의 파일을 여기로 끌어 놓으면 업로드합니다.')],
        [t('정보 창'), t('고른 파일의 미리보기와 정보를 보여 줍니다. 왼쪽 가장자리를 끌면 너비가 바뀝니다.')],
        [t('상태 줄'), t('항목 수와 진행 중인 전송이 보입니다.')],
        [t('전송 목록 단추'), t('업로드와 다운로드의 진행 상황을 엽니다.')],
      ]} />
      <h3>{t('NAS의 연결 상태')}</h3>
      <Tools numbered={false} list={[['online', t('연결됨'), t('바로 쓸 수 있습니다.')], ['offline', t('연결 끊김'), t('NAS가 꺼졌거나 네트워크가 끊겼습니다. 앱이 잠시 뒤 저절로 다시 연결하며, 이름을 우클릭해 바로 다시 연결할 수도 있습니다.')], ['lock', t('로그인 필요'), t('비밀번호나 OTP를 넣어야 합니다. 이름을 누르세요.')], ['update', t('연결 중'), t('NAS의 응답을 기다리고 있습니다.')]]} />
    </>,
    tools: () => <>
      <p className="sub">{t('단추에 마우스를 잠시 올리면 같은 설명이 풍선으로 나옵니다. 흐린 단추는 지금 쓸 수 없는 것이며, 풍선에 이유가 나옵니다.')}</p>
      <h3>{t('주소 줄')}</h3>
      <Shot name="address" alt={t('번호를 붙인 주소 줄의 왼쪽')} />
      <Tools list={[
        ['sidebar', t('사이드바 접기'), t('왼쪽 드라이브 목록을 아이콘만 남기고 접습니다. 다시 누르면 펼칩니다.'), K('Ctrl+B', '⌘B')],
        ['back', t('뒤로'), t('앞서 보던 폴더로 갑니다.'), K('Alt+←', '⌘[')], ['forward', t('앞으로'), t('뒤로 가기 전의 폴더로 갑니다.'), K('Alt+→', '⌘]')], ['up', t('위로'), t('한 단계 위의 폴더로 갑니다.'), K('Alt+↑', '⌘↑')],
        ['refresh', t('새로 고침'), t('폴더를 다시 읽습니다. 끝나면 확인 표시로 바뀝니다.'), 'F5'],
        ['starred', t('즐겨찾기 목록'), t('저장한 폴더를 펼쳐 바로 갑니다. 항목을 우클릭하면 순서를 바꾸거나 제거합니다.')],
        ['folder', t('현재 위치'), t('폴더의 경로입니다. 중간의 이름을 누르면 그 폴더로 갑니다.')],
        ['star', t('즐겨찾기'), t('보고 있는 폴더를 즐겨찾기에 넣거나 뺍니다.')], ['link', t('경로 복사'), t('폴더의 경로를 복사합니다.')],
      ]} />
      <Shot name="address2" alt={t('번호를 붙인 주소 줄의 오른쪽')} />
      <Tools list={[
        ['search', t('검색 실행'), t('색인에서 찾습니다. Enter를 눌러도 됩니다.'), 'Enter'], ['filter', t('찾기'), t('찾을 이름의 글자를 넣습니다. 이 NAS와 모든 NAS는 Enter를 눌러야 찾고, 이 폴더는 치는 대로 거릅니다. Esc로 지웁니다.')], ['database', t('찾을 범위'), t('이 폴더, 이 NAS, 모든 NAS 중에서 고릅니다.')],
        ['tools', t('도구'), t('중복 파일 찾기 같은 도구를 엽니다.')], ['help', t('도움말'), t('이 페이지를 엽니다.'), 'F1'], ['settings', t('설정'), t('모양, 파일 작업, 색인, NAS, 업데이트를 바꿉니다.'), mac ? '⌘,' : undefined],
      ]} />
      <p className="sub">{t('필요할 때만 나오는 것: 색인을 만드는 동안 검색 칸에 도는 아이콘, 새 버전이 나왔을 때의 업데이트 단추.')}</p>
      <h3>{t('작업 도구')}</h3>
      <Shot name="commands" alt={t('번호를 붙인 작업 도구')} />
      <Tools list={[
        ['newFolder', t('새 폴더'), t('보고 있는 폴더 안에 만듭니다.')], ['upload', t('업로드'), t('컴퓨터의 파일을 골라 올립니다. 폴더는 빈 곳을 우클릭해 폴더 업로드를 고르세요.')], ['download', t('다운로드'), t('고른 파일과 폴더를 컴퓨터에 받습니다.')],
        ['copy', t('복사'), t('고른 항목을 복사합니다. 잘라내기는 우클릭 메뉴에 있습니다.'), K('Ctrl+C', '⌘C')], ['paste', t('붙여넣기'), t('복사하거나 잘라낸 항목을 이 폴더에 넣습니다.'), K('Ctrl+V', '⌘V')],
        ['rename', t('이름 변경'), t('고른 항목 하나의 이름을 바꿉니다.'), 'F2'], ['remove', t('삭제'), t('고른 항목을 지웁니다. NAS의 휴지통이 꺼져 있으면 되돌릴 수 없습니다.'), K('Delete', '⌘⌫')],
        ['eye', t('숨김 항목 표시'), t('점(.)으로 시작하는 이름과 NAS의 내부 폴더를 보이거나 숨깁니다.')], ['ext', t('파일 확장명 표시'), t('이름 끝의 .jpg 같은 확장명을 보이거나 숨깁니다.')],
        ['split', t('두 칸으로 보기'), t('목록을 왼쪽과 오른쪽 두 칸으로 나눕니다. 다시 누르면 한 칸으로 돌아옵니다.')], ['panel', t('미리보기 패널 표시'), t('오른쪽 정보 창을 켜고 끕니다.')],
        ['compact', t('자세히'), t('이름, 날짜, 종류, 크기를 목록으로 봅니다.')], ['tiles', t('타일'), t('큰 아이콘으로 봅니다.')],
      ]} />
      <h3>{t('탭 줄')}</h3>
      <Tools numbered={false} list={[['plus', t('새 탭'), t('보고 있는 폴더를 새 탭으로 하나 더 엽니다.'), K('Ctrl+T', '⌘T')], ['close', t('탭 닫기'), t('탭이 두 개 이상일 때 나옵니다.'), K('Ctrl+W', '⌘W')], ['chevron', t('탭 넘기기'), t('탭이 많아 다 보이지 않을 때 양쪽에 나옵니다.')]]} />
    </>,
    files: () => <>
      <Shot name="menu" alt={t('파일을 우클릭한 메뉴')} />
      <List of={[
        t('여러 개를 고르려면 Ctrl(⌘)이나 Shift를 누르고 클릭합니다.'), t('파일이나 빈 곳을 우클릭하면 할 수 있는 작업이 모두 나옵니다.'), t('파일을 창에 끌어 놓아도 업로드됩니다.'),
        t('NAS와 내 컴퓨터 사이에서도 복사하거나 잘라내 붙여 넣을 수 있습니다.'), t('항목을 끌어 폴더, 사이드바의 폴더, 탭에 놓아도 됩니다. 같은 NAS 안에서는 옮기고, 다른 NAS나 내 컴퓨터로는 복사합니다. Shift를 누르고 놓으면 옮기고, Ctrl(Mac은 Option)을 누르고 놓으면 복사합니다.'), t('잘라내기는 전송이 모두 끝난 뒤에 원본을 지웁니다. 건너뛴 파일은 원래 자리에 남습니다.'),
        t('NAS에서 다른 NAS로도 복사하거나 옮길 수 있습니다. 파일은 이 컴퓨터를 거쳐 바로 넘어가며 디스크에 저장하지 않습니다. 속도는 두 NAS와 이 컴퓨터 사이의 연결 중 느린 쪽에 맞춰집니다.'),
      ]} />
      <h3>{t('두 칸으로 보기')}</h3>
      <Shot name="split" alt={t('왼쪽과 오른쪽 칸에 서로 다른 NAS를 연 화면')} />
      <List of={[
        t('작업 도구 오른쪽의 두 칸 단추를 누르면 목록이 둘로 나뉩니다. 칸마다 다른 드라이브와 폴더를 따로 오갑니다.'),
        t('누른 칸이 지금 다루는 칸이 되고 위쪽 줄이 진하게 표시됩니다. 주소 줄, 작업 도구, 사이드바, 정보 창은 이 칸을 다룹니다. Tab 키로 칸을 바꿉니다.'),
        t('칸 위쪽 줄의 드라이브 이름을 누르면 그 칸에서 볼 드라이브나 즐겨찾기를 고릅니다. 경로의 폴더 이름을 누르면 그 폴더로, 끝의 화살표를 누르면 안에 있는 폴더로 갑니다.'),
        t('반대쪽에 복사(F5)와 반대쪽으로 옮기기(F6)는 고른 항목을 반대쪽 칸이 보는 폴더로 보냅니다. 항목을 반대쪽 칸에 끌어 놓아도 됩니다.'),
        t('가운데 경계를 끌면 너비가 바뀌고, 두 번 누르면 반으로 나눕니다. 두 칸으로 볼지와 오른쪽 칸의 위치는 다음에 켤 때도 그대로입니다.'),
      ]} />
      <h3>{t('같은 이름이 있을 때')}</h3>
      <Tools numbered={false} list={[['forward', t('건너뛰기'), t('같은 이름은 그대로 두고 나머지만 옮깁니다.')], ['copy', t('둘 다 유지'), t('새 파일의 이름에 번호를 붙입니다.')], ['warn', t('덮어쓰기'), t('원래 파일을 새 파일로 바꿉니다. 되돌릴 수 없습니다.')]]} />
    </>,
    find: () => <>
      <h3>{t('즐겨찾기')}</h3>
      <Shot name="favorites" alt={t('펼친 즐겨찾기 목록')} />
      <List of={[t('주소 줄의 별을 누르거나, 폴더를 우클릭해 추가합니다.'), t('새로 고침 옆의 별 단추를 누르면 목록이 펼쳐집니다.')]} />
      <h3>{t('찾기')}</h3>
      <Shot name="search" alt={t('모든 NAS에서 찾은 결과')} />
      <List of={[
        t('이 폴더는 보고 있는 폴더의 이름만, 이 NAS와 모든 NAS는 하위 폴더까지 찾습니다.'), t('처음 연결하면 파일 이름을 모아 색인을 만듭니다. 만드는 동안에도 찾을 수 있습니다.'),
        t('색인은 이 컴퓨터에만 저장합니다. 파일의 내용은 찾지 않습니다.'), t('위치 열기를 누르면 그 파일이 있는 폴더로 갑니다.'),
      ]} />
      <h3>{t('중복 파일 찾기')}</h3>
      <List of={[
        t('주소 줄 오른쪽의 도구 단추에서 고릅니다. 색인에서 찾으므로 드라이브가 많고 파일이 많아도 빠릅니다. 여러 드라이브에 걸친 것도 찾습니다.'),
        t('이름과 크기가 같은 것, 또는 크기만 같은 것을 같은 파일로 봅니다. 내용까지 비교하지는 않으니 지우기 전에 위치 열기로 확인하세요.'),
        t('가장 오래된 것만 남기고 고르기를 누르면 묶음마다 가장 오래된 파일 하나만 빼고 고릅니다. 고른 것은 드라이브의 휴지통 설정에 따라 지워집니다.'),
        t('색인이 없는 드라이브는 찾지 않습니다. 드라이브 옆의 색인 만들기를 누르세요.'),
        t('찾은 결과는 자동으로 저장됩니다. 도구를 다시 열면 가장 최근 결과가 나오고, 저장한 결과에서 지난 결과를 고를 수 있습니다. 지운 파일은 저장한 결과에서도 빠지므로 여러 번에 나눠 정리할 수 있습니다. 최근 20개까지 남깁니다.'),
      ]} />
    </>,
    view: () => <>
      <Shot name="viewer" alt={t('사진을 크게 본 화면')} />
      <List of={[t('영상, 음악, 사진, PDF, 텍스트는 두 번 누르면 앱 안에서 열립니다. 화살표로 같은 종류의 다음 파일을 봅니다.'), t('영상은 받으면서 바로 재생합니다. 재생하지 못하는 형식은 바꿔 가며 보여 줍니다.'), t('Word, Excel, 한글 문서는 읽기 전용 사본을 받아 기본 앱으로 엽니다. 고쳤으면 다른 이름으로 저장한 뒤 다시 업로드하세요.')]} />
      <Tools numbered={false} list={[
        ['back', t('이전 파일'), t('폴더에서 같은 종류의 앞 파일을 봅니다.'), '←'], ['forward', t('다음 파일'), t('폴더에서 같은 종류의 다음 파일을 봅니다.'), '→'], ['download', t('다운로드'), t('보고 있는 파일을 컴퓨터에 받습니다. 내 컴퓨터의 파일이면 폴더에서 보기로 바뀝니다.')], ['close', t('닫기'), t('보기를 닫고 목록으로 돌아갑니다.'), 'Esc'],
      ]} />
      <h3>{t('영상과 음악 재생기')}</h3>
      <Tools numbered={false} list={[
        ['play', t('재생'), t('재생하거나 일시 정지합니다.'), t('스페이스')], ['clock', t('재생 위치'), t('막대를 끌거나 눌러 원하는 곳으로 갑니다.')], ['volume', t('소리 끄기'), t('소리를 끄거나 다시 켭니다.')], ['info', t('음량'), t('막대를 끌어 소리 크기를 바꿉니다.')], ['full', t('전체 화면'), t('영상을 화면에 가득 채웁니다.'), 'F'],
      ]} />
      <h3>{t('정보 창의 미리보기')}</h3>
      <Shot name="main" alt={t('사진을 골라 정보 창에서 본 화면')} />
      <List of={[t('이미지와 영상은 그림, 음악은 앨범 그림과 태그, 문서는 본문의 앞부분을 보여 줍니다.'), t('doc, xls, ppt 같은 예전 문서와 암호로 잠긴 문서는 미리보기가 없습니다.'), t('창의 너비가 1080픽셀 이하이면 정보 창을 숨깁니다. 패널 단추를 누르면 나옵니다.')]} />
      <h3>{t('압축 파일')}</h3>
      <Shot name="archive" alt={t('압축 파일을 골라 정보 창에서 안의 목록을 본 화면')} />
      <List of={[
        t('zip, tar, tar.gz, gz 파일을 고르면 풀지 않고 안에 든 파일의 수와 크기, 맨 위 항목을 보여 줍니다. 두 번 누르면 폴더를 오가며 모두 봅니다.'),
        t('zip은 끝에 있는 목록만 받으므로 큰 파일도 빨리 나옵니다. 한국어 Windows에서 만든 zip의 이름도 깨지지 않습니다.'),
        t('7z, rar, egg, alz는 안을 볼 수 없습니다. 받아서 여세요.'),
      ]} />
    </>,
    jobs: () => <>
      <Shot name="transfers" alt={t('열린 전송 목록')} />
      <Tools numbered={false} list={[
        ['close', t('취소'), t('대기 중이거나 진행 중인 전송을 멈춥니다.')], ['folder', t('폴더에서 보기'), t('받은 파일이 있는 폴더를 엽니다.')], ['refresh', t('다시 시도'), t('실패한 전송을 이어서 합니다. 끝난 다운로드는 다시 받습니다.')],
        ['remove', t('목록에서 지우기'), t('목록에서만 지웁니다. 받은 파일은 그대로 있습니다.')],
        ['close', t('모두 취소'), t('대기 중이거나 진행 중인 전송을 모두 멈춥니다.')], ['remove', t('끝난 항목 지우기'), t('완료, 실패, 취소된 항목을 목록에서 한 번에 지웁니다.')],
      ]} />
      <p>{t('NAS마다 두 개씩 동시에 전송합니다. 한 NAS가 느려도 다른 NAS의 전송은 계속됩니다.')}</p>
    </>,
    settings: () => <>
      <Shot name="settings" alt={t('설정 화면')} />
      <Tools numbered={false} list={[
        ['settings', t('일반'), t('언어, 자동 실행, 창을 닫을 때의 동작, 항목을 여는 방법')], ['palette', t('모양'), t('Windows 11과 Mac 스타일, 라이트와 다크')], ['eye', t('보기'), t('확인란, 항목 간격, 날짜 표시, 정보 창')],
        ['files', t('파일 작업'), t('다운로드 위치, 파일을 여는 앱, 삭제 확인')], ['search', t('검색'), t('검색할 범위와 NAS별 색인')], ['nas', 'NAS', t('연결 정보 수정, 진단, 설정 내보내기와 가져오기')],
        ['update', t('업데이트'), t('새 버전 확인과 설치')], ['info', t('정보'), t('버전과 오픈 소스 라이선스')],
      ]} />
    </>,
    keys: () => <table className="keys"><tbody>{([
      [t('모두 선택'), K('Ctrl+A', '⌘A')], [t('복사, 잘라내기, 붙여넣기'), K('Ctrl+C, X, V', '⌘C, X, V')], [t('열기'), 'Enter'], [t('이름 변경'), 'F2'], [t('삭제'), K('Delete', '⌘⌫')],
      [t('뒤로, 앞으로'), K('Alt+←, Alt+→', '⌘[, ⌘]')], [t('위로'), K('Alt+↑, Backspace', '⌘↑, Backspace')], [t('새 탭'), K('Ctrl+T', '⌘T')], [t('탭 닫기'), K('Ctrl+W', '⌘W')], [t('사이드바 접고 펼치기'), K('Ctrl+B', '⌘B')],
      [t('새로 고침'), K('F5, Ctrl+R', 'F5, ⌘R')], [t('두 칸 사이 오가기'), 'Tab'], [t('반대쪽 칸에 복사, 옮기기'), 'F5, F6'], [t('도움말'), 'F1'], ...(mac ? [[t('설정'), '⌘,']] : []), [t('선택 해제, 창 닫기'), 'Esc'], [t('영상 재생과 멈춤, 전체 화면'), t('스페이스, F')],
    ] as [string, string][]).map(([what, keys]) => <tr key={what}><th scope="row">{what}</th><td><kbd>{keys}</kbd></td></tr>)}</tbody></table>,
    trouble: () => <>
      <h3>{t('연결할 수 없습니다')}</h3><p>{t('같은 주소로 브라우저에서 DSM이 열리는지 먼저 확인하세요. 밖에서 연결한다면 공유기에서 포트를 열었는지, QuickConnect가 켜져 있는지 확인하세요.')}</p>
      <h3>{t('목록은 보이는데 파일을 열거나 받을 수 없습니다')}</h3><p>{t('설정의 NAS에서 진단을 누르고 결과를 복사해 알려 주세요. 주소, 계정, 파일 이름은 들어 있지 않습니다.')}</p>
      <h3>{t('NAS가 접속을 차단했다고 나옵니다')}</h3><p>{t('비밀번호를 여러 번 틀리면 DSM이 막습니다. DSM 제어판의 보안에서 차단 목록을 확인하세요.')}</p>
      <h3>{t('찾는 파일이 나오지 않습니다')}</h3><p>{t('설정의 검색에서 색인을 다시 만들어 보세요. 숨김 항목은 표시를 켜야 나옵니다.')}</p>
      <h3>{t('인증서가 바뀌었다고 나옵니다')}</h3><p>{t('NAS의 인증서를 새로 만든 적이 없다면 승인하지 마세요. 다른 장비가 NAS인 척하는 것일 수 있습니다.')}</p>
      <div className="links"><button type="button" onClick={onLink}><Icon name="open" size={14} />{t('위키에서 자세히 보기')}</button></div>
    </>,
  }
  return (
    <PagesDialog className="help" title={t('도움말')} navLabel={t('도움말 차례')} closeLabel={t('도움말 닫기')} page={page} onPage={setPage} onClose={onClose}
      pages={Object.fromEntries((Object.keys(PAGES) as Page[]).map((k) => [k, { label: pageLabel(k), icon: PAGE_ICON[k], sub: !PAGES[k] }])) as Record<Page, { label: string; icon: IconName; sub?: boolean }>}>
      {content[page]()}
    </PagesDialog>
  )
}
