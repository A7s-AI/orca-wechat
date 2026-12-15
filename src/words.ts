import type { Phase } from './model.ts'
export const words: Record<Phase, [string, string]> = {
  review: ['待电脑确认', 'Review on desktop'],
  dispatching: ['正在转交', 'Submitting'],
  accepted: ['Orca 已接收', 'Accepted by Orca'],
  blocked: ['请回 Orca 处理', 'Action needed in Orca'],
  answered: ['本轮已结束', 'Turn ended'],
  uncertain: ['归属或结果待核对', 'Check in Orca'],
  failed: ['本轮未成功', 'Turn failed'],
  shared: ['已带到微信', 'Shared'],
  dismissed: ['已跳过', 'Dismissed'],
  completed: ['电脑已确认完成', 'Confirmed complete on desktop']
}
