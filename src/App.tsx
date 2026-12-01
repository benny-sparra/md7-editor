import { useTranslation } from 'react-i18next'

export default function App() {
  const { t } = useTranslation()
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">{t('app.heading')}</h1>
      <p className="mt-2 text-muted-foreground">{t('app.tagline')}</p>
    </main>
  )
}
