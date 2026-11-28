import { toast } from 'sonner'
import { AtSign } from 'lucide-react'
import { useApp } from '@/AppContext'
import { Button } from './ui/button'
import { copyToClipboard } from '@/lib/download'
import { emailList } from '@/lib/participants'
import type { Participant } from '@/lib/types'

/** Copies the emails of the people currently shown, ready to paste in the Bcc field. Nothing is sent. */
export function CopyEmailsButton({ list }: { list: Pick<Participant, 'email'>[] }) {
  const { t } = useApp()
  const copy = async () => {
    const { text, count } = emailList(list)
    if (!count) return toast.warning(t('noEmailsToCopy'))
    if (await copyToClipboard(text)) toast.success(t('emailsCopied', { n: count }))
    else toast.error(t('copyFailed'))
  }
  return (
    <Button variant="outline" onClick={copy}>
      <AtSign /> {t('copyEmails')}
    </Button>
  )
}
