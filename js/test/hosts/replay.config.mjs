import { resolve } from 'node:path'

export default {
    resolve: { alias: { 'vite-plus/test': 'vitest', '@optio/shared': resolve('optio/shared/index.ts') } },
    test: { include: ['{synara,optio,vue-tui,paseo}/**/*.test.ts'] }
}
