// 让 Node 直接加载项目里的 TypeScript 源文件：
// 1) 无扩展名的相对导入补成 .ts（项目为了配合 Vite 使用无扩展名导入）；
// 2) 类型注解交给 Node 自带的类型擦除。
// 用法：node --import ./scripts/ts-import.mjs scripts/check-drawguess.mjs
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[cm]?[jt]sx?$/i.test(specifier)) {
      try {
        return nextResolve(specifier + '.ts', context)
      } catch {
        // 回落到默认解析
      }
    }
    return nextResolve(specifier, context)
  }
})
