import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Without vitest globals, Testing Library cannot unmount between tests by itself.
afterEach(cleanup)

// CI runs every plugin's tests at once, and there a wizard step can take over a second: the default 1 s for
// findBy*/waitFor made "registers the risk" fail now and then. A passing wait still returns as soon as it can.
const ASYNC_UTIL_TIMEOUT_MS = 5000
configure({ asyncUtilTimeout: ASYNC_UTIL_TIMEOUT_MS })

// jsdom has no layout: Radix Select scrolls the chosen option into view and checks pointer capture.
Element.prototype.scrollIntoView ??= function scrollIntoView() {}
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}
