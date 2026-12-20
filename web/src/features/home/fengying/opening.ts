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
import type { TopNavLink } from '@/components/layout/types'

import chatgpt from './art/chatgpt.webp'
import claude from './art/claude.webp'
import deepseek from './art/deepseek.webp'
import gemini from './art/gemini.webp'
import glm from './art/glm.webp'
import grok from './art/grok.webp'
import qwen from './art/qwen.webp'

// 入口只依赖各角色的原画 URL，高清档和舞台组件留在首页异步包。
export const originals = { claude, deepseek, chatgpt, gemini, glm, qwen, grok }
type Model = keyof typeof originals
const models = Object.keys(originals) as Model[]
const lastCharacter = 'fengying.home.lastCharacter'
let prepared: { id: Model; hint: HTMLLinkElement } | undefined

export function isFengyingHost(host: string) {
  return (
    host === 'api.fengying.xin' ||
    (import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(host))
  )
}

// 只区分同时指向本站关于页的两个菜单，后台改用独立文档地址时保留原链接。
export function guideLinks(links: TopNavLink[]) {
  if (!links.some((link) => !link.external && link.href === '/about')) {
    return links
  }
  return links.map((link) =>
    link.external &&
    ['/about', 'https://api.fengying.xin/about'].includes(link.href)
      ? { ...link, href: '/about#clients' }
      : link
  )
}

export function openingModel() {
  if (prepared) return prepared.id
  let last: string | null = null
  try {
    last = sessionStorage.getItem(lastCharacter)
  } catch {
    // 浏览器禁用存储时仍可随机开场。
  }
  const choices = models.filter((id) => id !== last)
  return choices[Math.floor(Math.random() * choices.length)]
}

export function preloadHomePortrait() {
  if (
    typeof window === 'undefined' ||
    prepared ||
    document.hidden ||
    location.pathname !== '/' ||
    !isFengyingHost(location.hostname)
  ) {
    return
  }
  const id = openingModel()
  const hint = document.createElement('link')
  hint.rel = 'preload'
  hint.setAttribute('as', 'image')
  hint.fetchPriority = 'high'
  hint.href = originals[id]
  prepared = { id, hint }
  document.head.append(hint)
}

export function rememberModel(id: Model) {
  // 组件提交后才释放首选，同一轮 StrictMode 渲染会读到相同角色。
  prepared?.hint.remove()
  prepared = undefined
  try {
    sessionStorage.setItem(lastCharacter, id)
  } catch {
    // 隐私模式下跳过记录。
  }
}
