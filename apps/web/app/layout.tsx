import './styles.css'
import { appName } from '@shareoff/shared'
export const metadata = { title: appName }
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>
}
