import Install from './Install'
import {LanguageProvider} from './language'
import './styles.css'
import { appName } from '@shareoff/shared'
export const metadata = { title: appName }
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:"try{document.documentElement.dataset.theme=localStorage.getItem('theme')==='dark'?'dark':'light'}catch{}"}}/></head><body><LanguageProvider>{children}<Install/></LanguageProvider></body></html>
}
