import { generate, type GenerateRequest } from './generator'

self.onmessage = (event: MessageEvent<GenerateRequest>) => {
  const result = generate(event.data)
  self.postMessage(result)
}
