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
import { useQuery } from '@tanstack/react-query'
import { Check, Layers, LayoutGrid } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { LoadingState } from '@/components/loading-state'
import { Field, FieldDescription, FieldTitle } from '@/components/ui/field'
import {
  FormControl,
  FormDescription,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { getPricing } from '@/features/pricing/api'
import { isFengyingSite } from '@/lib/fengying'
import { getLobeIcon } from '@/lib/lobe-icon'
import { requireServerSuccess } from '@/lib/server-error-message'

import { buildVendorGroups, featuredModels } from '../lib/vendor-groups'
import {
  ApiKeyGroupCombobox,
  type ApiKeyGroupOption,
} from './api-key-group-combobox'

type GroupPickerProps = {
  open: boolean
  loading: boolean
  unavailable?: boolean
  options: ApiKeyGroupOption[]
  models?: string[]
  autoGroups: string[]
  value?: string
  onValueChange: (group: string) => void
}

export function ApiKeyGroupPicker(props: GroupPickerProps) {
  const { t } = useTranslation()
  const id = useId()
  const [filter, setFilter] = useState('All')
  const pricing = useQuery({
    queryKey: ['pricing', 'key-groups'],
    enabled: props.open,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      try {
        const response = requireServerSuccess(await getPricing())
        return Array.isArray(response.data) ? response.data : []
      } catch {
        // 目录只用于筛选，失败时继续使用登录分组，避免全局错误页打断编辑。
        return []
      }
    },
  })
  const loading = pricing.isLoading || props.loading
  const { vendors, modelsByGroup } = useMemo(
    () =>
      buildVendorGroups({
        groups: props.options.map((group) => group.value),
        models: props.models ?? [],
        pricing: pricing.data ?? [],
        autoGroups: props.autoGroups,
      }),
    [props.options, props.models, pricing.data, props.autoGroups]
  )
  const active = vendors.find((vendor) => vendor.name === filter)
  const options = useMemo(
    () =>
      props.options.map((group) => {
        const models = modelsByGroup.get(group.value)
        return {
          ...group,
          models,
          highlights: featuredModels(models, active?.name),
        }
      }),
    [props.options, modelsByGroup, active]
  )
  const outside = active && props.value && !active.groups.has(props.value)
  const selectedVendor = active?.name ?? 'All'

  return (
    <>
      <Field>
        <FieldTitle id={id}>{t('Vendor')}</FieldTitle>
        {vendors.length > 0 && (
          <ToggleGroup
            aria-labelledby={id}
            aria-describedby={`${id}-hint`}
            variant='outline'
            spacing={2}
            className='grid w-full grid-cols-3 items-stretch gap-2 sm:grid-cols-5'
            value={[selectedVendor]}
            onValueChange={(values) => {
              if (values.length) setFilter(values[0])
            }}
          >
            {[{ name: 'All', icon: undefined }, ...vendors].map((vendor) => {
              const selected = vendor.name === selectedVendor
              let label = vendor.name
              let icon
              if (vendor.name === 'All') {
                label = t('All')
                icon = <LayoutGrid className='size-5' />
              } else if (vendor.name === 'Other') {
                label = t('Other')
                icon = <Layers className='size-5' />
              } else {
                icon = getLobeIcon(vendor.icon, 20)
              }
              return (
                <ToggleGroupItem
                  type='button'
                  key={vendor.name}
                  value={vendor.name}
                  className='bg-muted/25 hover:border-primary/50 aria-pressed:border-primary aria-pressed:bg-primary/10 relative h-auto min-h-16 min-w-0 flex-col gap-1 rounded-xl px-1 py-1.5 text-xs whitespace-normal'
                >
                  <span
                    aria-hidden='true'
                    className='bg-background ring-border flex size-7 items-center justify-center rounded-full ring-1 [&>svg]:size-5'
                  >
                    {icon}
                  </span>
                  <span className='wrap-anywhere'>{label}</span>
                  {selected && (
                    <Check
                      aria-hidden='true'
                      className='bg-foreground text-background absolute top-1 right-1 size-4 rounded-full p-0.5'
                    />
                  )}
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        )}
        {loading && <LoadingState inline size='sm' message={t('Loading...')} />}
        <FieldDescription id={`${id}-hint`} className='text-xs'>
          {vendors.length > 0 &&
            t(
              'Filter groups by model brand. To restrict models, use Model Limits in Advanced Settings.'
            )}
          {!loading &&
            vendors.length === 0 &&
            t('Vendor filters are unavailable. You can still select a group.')}
        </FieldDescription>
      </Field>
      <FormItem className='min-w-0'>
        <FormLabel>{t('Group')}</FormLabel>
        <FormControl aria-invalid={props.unavailable}>
          <ApiKeyGroupCombobox
            options={options}
            visibleGroups={active?.groups}
            autoGroups={isFengyingSite() ? props.autoGroups : undefined}
            vendorModels={active?.models}
            value={props.value}
            onValueChange={props.onValueChange}
            placeholder={t('Follow user group')}
          />
        </FormControl>
        {props.unavailable && (
          <FormDescription role='alert' className='text-destructive text-xs'>
            {t(
              'The current group is no longer available. Select another group before saving.'
            )}
          </FormDescription>
        )}
        {!props.unavailable && outside && (
          <FormDescription role='status' className='text-xs'>
            {t(
              'The current group is outside this filter. Select a group to change it.'
            )}
          </FormDescription>
        )}
        <FormMessage />
      </FormItem>
    </>
  )
}
