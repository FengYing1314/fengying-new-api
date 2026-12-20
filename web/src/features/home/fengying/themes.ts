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
import chatgptHD from './art/chatgpt-hd.webp'
import chatgptLarge from './art/chatgpt-large.webp'
import chatgptThumb from './art/chatgpt-thumb.webp'
import chatgptUltra from './art/chatgpt-ultra.webp'
import claudeHD from './art/claude-hd.webp'
import claudeLarge from './art/claude-large.webp'
import claudeThumb from './art/claude-thumb.webp'
import claudeUltra from './art/claude-ultra.webp'
import deepseekHD from './art/deepseek-hd.webp'
import deepseekLarge from './art/deepseek-large.webp'
import deepseekThumb from './art/deepseek-thumb.webp'
import deepseekUltra from './art/deepseek-ultra.webp'
import geminiHD from './art/gemini-hd.webp'
import geminiLarge from './art/gemini-large.webp'
import geminiThumb from './art/gemini-thumb.webp'
import geminiUltra from './art/gemini-ultra.webp'
import glmHD from './art/glm-hd.webp'
import glmLarge from './art/glm-large.webp'
import glmThumb from './art/glm-thumb.webp'
import glmUltra from './art/glm-ultra.webp'
import grokHD from './art/grok-hd.webp'
import grokLarge from './art/grok-large.webp'
import grokThumb from './art/grok-thumb.webp'
import grokUltra from './art/grok-ultra.webp'
import chatgptOrbit from './art/orbit/chatgpt.webp'
import claudeOrbit from './art/orbit/claude.webp'
import deepseekOrbit from './art/orbit/deepseek.webp'
import geminiOrbit from './art/orbit/gemini.webp'
import glmOrbit from './art/orbit/glm.webp'
import grokOrbit from './art/orbit/grok.webp'
import qwenOrbit from './art/orbit/qwen.webp'
import qwenHD from './art/qwen-hd.webp'
import qwenLarge from './art/qwen-large.webp'
import qwenThumb from './art/qwen-thumb.webp'
import qwenUltra from './art/qwen-ultra.webp'
import { originals } from './opening'

// 原画坐标用于保持眼部光效、宽屏构图和手机裁切一致。
// thumbCrop 记录头像在 1672 × 941 原画上的左、上、宽，高度沿用头像比例。
export const cast = [
  {
    id: 'claude',
    name: 'Claude',
    icon: 'Claude',
    maker: 'Anthropic',
    accent: '#ffab73',
    ink: '#180c0b',
    src: originals.claude,
    hd: claudeHD,
    large: claudeLarge,
    ultra: claudeUltra,
    thumb: claudeThumb,
    orbit: claudeOrbit,
    anchor: ['73%', '39%'],
    thumbCrop: [845, 92, 672],
    eyes: [
      [1104, 409],
      [1258, 370],
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    icon: 'DeepSeek',
    maker: 'DeepSeek AI',
    accent: '#6ad5ff',
    ink: '#030e20',
    src: originals.deepseek,
    hd: deepseekHD,
    large: deepseekLarge,
    ultra: deepseekUltra,
    thumb: deepseekThumb,
    orbit: deepseekOrbit,
    anchor: ['74%', '45%'],
    thumbCrop: [712, 62, 784],
    eyes: [
      [1022, 434],
      [1183, 386],
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    icon: 'OpenAI',
    maker: 'OpenAI',
    accent: '#d6caff',
    ink: '#17112e',
    src: originals.chatgpt,
    hd: chatgptHD,
    large: chatgptLarge,
    ultra: chatgptUltra,
    thumb: chatgptThumb,
    orbit: chatgptOrbit,
    anchor: ['74%', '42%'],
    thumbCrop: [674, 0, 896],
    eyes: [
      [1063, 398],
      [1223, 364],
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    icon: 'Gemini',
    maker: 'Google',
    accent: '#dab0ff',
    ink: '#130b27',
    src: originals.gemini,
    hd: geminiHD,
    large: geminiLarge,
    ultra: geminiUltra,
    thumb: geminiThumb,
    orbit: geminiOrbit,
    anchor: ['74%', '39.5%'],
    thumbCrop: [806, 130, 672],
    eyes: [
      [1054, 444],
      [1229, 411],
    ],
  },
  {
    id: 'glm',
    name: 'GLM',
    icon: 'Zhipu',
    maker: 'Zhipu AI',
    accent: '#aaccff',
    ink: '#060e1d',
    src: originals.glm,
    hd: glmHD,
    large: glmLarge,
    ultra: glmUltra,
    thumb: glmThumb,
    orbit: glmOrbit,
    anchor: ['73%', '42%'],
    thumbCrop: [758, 59, 784],
    eyes: [
      [1067, 421],
      [1244, 393],
    ],
  },
  {
    id: 'qwen',
    name: 'Qwen',
    icon: 'Qwen',
    maker: 'Alibaba Cloud',
    accent: '#9ac7ff',
    ink: '#09182c',
    src: originals.qwen,
    hd: qwenHD,
    large: qwenLarge,
    ultra: qwenUltra,
    thumb: qwenThumb,
    orbit: qwenOrbit,
    anchor: ['71.5%', '41%'],
    thumbCrop: [820, 66, 672],
    eyes: [
      [1086, 381],
      [1226, 346],
    ],
  },
  {
    id: 'grok',
    name: 'Grok',
    icon: 'Grok',
    maker: 'xAI',
    accent: '#f8d9a8',
    ink: '#210c19',
    src: originals.grok,
    hd: grokHD,
    large: grokLarge,
    ultra: grokUltra,
    thumb: grokThumb,
    orbit: grokOrbit,
    anchor: ['73%', '43%'],
    thumbCrop: [630, 1, 896],
    eyes: [
      [999, 423],
      [1156, 373],
    ],
  },
] as const
export type Character = (typeof cast)[number]
