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
export function isFengyingHost(host: string) {
  return (
    host === 'api.fengying.xin' ||
    (import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(host))
  )
}

export function isFengyingSite(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  // 备用入口共用计价和版本显示策略，首页与关于页仍只匹配原主站。
  return isFengyingHost(host) || host === 'api.fy-meow.com'
}
