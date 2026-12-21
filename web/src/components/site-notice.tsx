/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useLocation } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import { Maple, siteName } from '@/features/home/fengying/brand'
import { useNotificationStore } from '@/stores/notification-store'

export function SiteNotice({ notice }: { notice: string }) {
  const eligible = useLocation({
    select: ({ pathname, searchStr, hash }) =>
      (pathname === '/' || pathname === '/dashboard/overview') &&
      !searchStr &&
      !hash,
  })
  return eligible ? <UnreadNotice key={notice} notice={notice} /> : null
}

function UnreadNotice({ notice }: { notice: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!notice || useNotificationStore.getState().lastReadNotice === notice) {
      return
    }
    const show = () => {
      if (
        document.hidden ||
        document.activeElement?.closest(
          'input, textarea, select, [contenteditable="true"], [role="textbox"]'
        ) ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]'
        )
      ) {
        return
      }

      // 同源其他标签页可能刚读过。持久化不可用时仍沿用本页内存状态。
      if (useNotificationStore.getState().lastReadNotice === notice) return
      void useNotificationStore.persist?.rehydrate()
      const store = useNotificationStore.getState()
      if (store.lastReadNotice === notice || store.isNoticeClosed()) return
      setOpen(true)
      store.markNoticeRead(notice)
    }
    const timer = window.setTimeout(show, 650)
    document.addEventListener('visibilitychange', show)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', show)
    }
  }, [notice])

  if (!open) return null
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={
        <>
          <Maple />
          {siteName}
          <span className='text-muted-foreground border-s ps-3 text-sm font-normal'>
            {t('System Notice')}
          </span>
        </>
      }
      titleClassName='flex items-center gap-3 text-lg [&_svg]:size-7'
      headerClassName='border-b pb-4 pe-6'
      contentClassName='max-h-[85dvh] overflow-y-hidden border-t-2 border-t-orange-400 bg-[#fffdfa] text-stone-950 sm:max-w-lg dark:bg-[#191920] dark:text-stone-50'
      bodyClassName='text-sm leading-7 [overflow-wrap:anywhere]'
      footer={
        <Button
          onClick={() => setOpen(false)}
          className='h-10 min-w-28 bg-[#39241c] text-[#fff5e8] hover:bg-[#523428] dark:bg-[#ffe6c9] dark:text-[#241913] dark:hover:bg-[#fff0e1]'
        >
          {t('Got it')}
        </Button>
      }
    >
      <RichContent
        breaks
        content={notice}
        className='max-w-none [&_a]:text-orange-900 [&_a]:underline-offset-3 dark:[&_a]:text-orange-200'
      />
    </Dialog>
  )
}
