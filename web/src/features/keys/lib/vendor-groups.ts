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
import type { TFunction } from 'i18next'

import type { PricingModel } from '@/features/pricing/types'
import { hasSameMiMoRate, resolveModelProvider } from '@/lib/model-provider'

type GroupAccess = {
  groups: string[]
  autoGroups: string[]
  models: string[]
  pricing: Pick<PricingModel, 'model_name' | 'enable_groups'>[]
}

type Vendor = {
  name: string
  icon?: string
  groups: Set<string>
  models: Set<string>
}

const featured = [
  {
    id: 'gpt-6.3-astra',
    vendor: 'OpenAI',
    label: 'GPT-6.3 Astra (Codex Responses)',
  },
  {
    id: 'deepseek-v4.1-flash-1214',
    vendor: 'DeepSeek',
    label: 'DeepSeek V4.1 Flash 1214',
  },
]

export function featuredModels(
  models?: Set<string>,
  vendor?: string
): string[] {
  return featured
    .filter(
      (item) => models?.has(item.id) && (!vendor || vendor === item.vendor)
    )
    .map((item) => item.label)
}

function vendorPriority(name: string): number {
  const index = featured.findIndex((item) => item.vendor === name)
  if (index >= 0) return index
  return name === 'Other' ? featured.length + 1 : featured.length
}

export function buildVendorGroups(access: GroupAccess) {
  const vendors = new Map<string, Vendor>()
  const modelsByGroup = new Map<string, Set<string>>()
  const available = new Set(access.groups)
  const models = new Set(access.models)
  const auto = new Set(available.has('auto') ? access.autoGroups : [])

  for (const item of access.pricing) {
    const model = item?.model_name
    if (
      typeof model !== 'string' ||
      !model.trim() ||
      !models.has(model) ||
      !Array.isArray(item.enable_groups)
    ) {
      continue
    }
    const groups = item.enable_groups.filter(
      (group) => group !== 'auto' && available.has(group)
    )
    if (!groups.length) continue
    if (groups.some((group) => auto.has(group))) groups.push('auto')

    // 只按模型品牌分类，目录的供应商元数据可能缺失或指向代理商。
    const provider = resolveModelProvider(model)
    const name = provider?.name ?? 'Other'
    let vendor = vendors.get(name)
    if (!vendor) {
      vendor = {
        name,
        icon: provider?.icon,
        groups: new Set(),
        models: new Set(),
      }
      vendors.set(name, vendor)
    }
    vendor.models.add(model)
    for (const group of groups) {
      vendor.groups.add(group)
      const names = modelsByGroup.get(group) ?? new Set<string>()
      names.add(model)
      modelsByGroup.set(group, names)
    }
  }

  return {
    vendors: [...vendors.values()].sort(
      (a, b) =>
        vendorPriority(a.name) - vendorPriority(b.name) ||
        a.name.localeCompare(b.name)
    ),
    modelsByGroup,
  }
}

type GroupChoice = {
  value: string
  ratio?: number | string
  models?: Set<string>
}

function validRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0
}

// 只在同一型号内比较，基准是这把密钥的自动顺序中首个支持该型号的分组。
export function getGroupGuide(
  t: TFunction,
  options: GroupChoice[],
  autoGroups: string[],
  search: string,
  vendorModels?: Set<string>
) {
  const groups = options.filter(
    (item) => item.value !== 'auto' && item.models?.size
  )
  if (!groups.length) return
  const byName = new Map(groups.map((item) => [item.value, item]))
  const order = options.some((item) => item.value === 'auto')
    ? autoGroups.filter((name) => byName.has(name))
    : []
  const labels = new Map<string, string>()
  if (order.length) {
    labels.set('auto', t('Everyday use'))
    for (const { value } of groups) {
      labels.set(
        value,
        order.includes(value) ? t('In Auto') : t('Pick manually')
      )
    }
  }
  const query = search.trim().toLowerCase()
  const models =
    vendorModels ?? new Set(groups.flatMap((item) => [...(item.models ?? [])]))
  const matches = [...models].filter((id) => id.toLowerCase().includes(query))
  const exact = matches.find((id) => id.toLowerCase() === query)
  const targets = exact ? [exact] : matches
  if (targets.length === 1) {
    const id = targets[0]
    const first = order.find((name) => byName.get(name)?.models?.has(id))
    const base = first && byName.get(first)?.ratio
    if (first) labels.set(first, t('First in Auto'))
    if (validRate(base)) {
      for (const { value, models, ratio } of groups) {
        if (!models?.has(id) || !validRate(ratio)) continue
        if (ratio < base) labels.set(value, t('Lower rate'))
        if (ratio > base) labels.set(value, t('Higher-rate alternative'))
      }
    }
  }

  const sameRate =
    targets.length > 0 &&
    targets.every((id) =>
      hasSameMiMoRate(
        id,
        groups
          .filter((group) => group.models?.has(id))
          .map((group) => group.value),
        order,
        (name) => byName.get(name)?.ratio
      )
    )
  const hint = sameRate
    ? t('For MiMo, choose auto or MiMo. Both cost the same as {{group}}.', {
        group: '国模特价',
      })
    : t(
        'Search by model ID to compare rates. A fixed group disables cross-group retries.'
      )
  return { labels, hint }
}
