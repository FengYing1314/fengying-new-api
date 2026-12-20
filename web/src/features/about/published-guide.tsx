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
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatNumber } from '@/lib/format'

// 只移动已由 RichContent 清洗、隔离的节点。保留原始价格、限制、链接与新加的段落。
function groupRows(root: ShadowRoot) {
  const headings = root.querySelectorAll<HTMLElement>('main.fyguide > .head')
  const groups: HTMLDetailsElement[] = []
  for (const head of headings) {
    if (!head.nextElementSibling?.matches('.row.labels')) continue
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    details.open = groups.length === 0
    head.before(details)
    summary.append(head)
    details.append(summary)
    while (
      details.nextElementSibling &&
      !details.nextElementSibling.matches('.head,.foot')
    ) {
      details.append(details.nextElementSibling)
    }
    groups.push(details)
  }
  const heading = root.querySelector<HTMLElement>('main.fyguide > h1')
  if (
    groups.length &&
    heading &&
    !heading.childElementCount &&
    heading.textContent?.trim() === '接入指南与分组价格'
  ) {
    heading.hidden = true
  }
  return groups
}

// 统一模型 ID 中常见的分隔符，保留版本号与价格中的小数点。
function searchable(text: string | null | undefined) {
  return (text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[\s_\p{Dash_Punctuation}]+/gu, '')
}

function filterRows(groups: HTMLDetailsElement[], value: string) {
  const term = searchable(value)
  const sections = groups.map((group) => ({
    group,
    rows: [...group.querySelectorAll<HTMLElement>('.row:not(.labels)')],
  }))
  // 全表没有命中行时才按分类名展开，避免同名分类带出不相关的分组。
  const hits = new Set(
    sections.flatMap(({ rows }) =>
      rows.filter((row) => searchable(row.textContent).includes(term))
    )
  )
  let count = 0
  for (const { group, rows } of sections) {
    const includeCategory =
      hits.size === 0 &&
      searchable(group.querySelector('summary')?.textContent).includes(term)
    let match = false
    for (const row of rows) {
      row.hidden = !includeCategory && !hits.has(row)
      if (!row.hidden) {
        match = true
        count++
      }
    }
    group.hidden = !match
    if (term) {
      group.dataset.expanded ??= String(group.open)
      group.open = match
    } else if (group.dataset.expanded !== undefined) {
      group.open = group.dataset.expanded === 'true'
      delete group.dataset.expanded
    }
  }
  return term ? count : null
}

export function PublishedGuide(props: { content: string }) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLDivElement>(null)
  const groups = useRef<HTMLDetailsElement[]>([])
  const [count, setCount] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const compact = !expanded

  useEffect(() => {
    const root = container.current?.querySelector('.fy-published')?.shadowRoot
    if (!root || !search.current) return
    groups.current = groupRows(root)
    search.current.hidden = !groups.current.length
    return () => {
      for (const group of groups.current) {
        const heading = group.querySelector('summary > .head')
        if (heading) group.before(heading)
        group.firstElementChild?.remove()
        group.replaceWith(...group.childNodes)
      }
    }
  }, [props.content])

  // 默认收起表前说明和组内附注，不碰单位、倍率、原密钥说明与来源链接。
  useEffect(() => {
    const root = container.current?.querySelector('.fy-published')?.shadowRoot
    if (!root || !groups.current.length) return
    const notes = root.querySelectorAll<HTMLElement>(
      'main.fyguide > :is(.sub,.primary,.note):has(~ details), main.fyguide > details > .note'
    )
    for (const note of notes) note.hidden = compact
  }, [compact, props.content])

  return (
    <div ref={container}>
      <div className='fy-lookup' hidden ref={search}>
        <label className='fy-find'>
          <Search aria-hidden='true' />
          <Input
            type='search'
            aria-label={t('Search groups or models')}
            placeholder={t('Search groups or models')}
            onChange={(event) => {
              setExpanded(false)
              setCount(filterRows(groups.current, event.target.value))
            }}
          />
        </label>
        <Button
          variant='ghost'
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t('Hide group notes') : t('Pricing and group notes')}
        </Button>
      </div>
      {count !== null && (
        <p role='status' className='fy-results'>
          {count
            ? t('Matching rows · {{total}}', { total: formatNumber(count) })
            : t('No results found')}
        </p>
      )}
      <RichContent
        mode='html'
        htmlVariant='isolated'
        content={props.content}
        className='fy-published'
      />
    </div>
  )
}
