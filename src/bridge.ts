import type { Action, Bot, Chat, View, PairView } from './model.ts'
declare module 'orca' {
  interface PluginRequests {
    view: { input: undefined; output: View }
    bots: { input: undefined; output: Bot[] }
    chats: { input: string; output: Chat[] }
    change: { input: Action; output: View }
    pair: { input: { op: string; pin?: string; epoch?: string }; output: PairView }
    binary: {
      input: {
        op: string
        epoch: string
        name?: string
        bytes?: string
        n?: number
        i?: number
        turn?: string
        offset?: number
      }
      output: { bytes?: string; size?: number }
    }
  }
  interface PluginPanelEvents {
    refresh: { epoch: string }
  }
}
