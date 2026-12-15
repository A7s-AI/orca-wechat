import {
  atom,
  read,
  set,
  env,
  plugin,
  Stack,
  Row,
  Text,
  Heading,
  Button,
  IconButton,
  Badge,
  Box,
  Input,
  Switch,
  Select,
  Separator,
  Spinner,
  EmptyState,
  Textarea,
  Tabs,
  Tab,
  Collapsible,
  Callout,
  RelativeTime,
  Toolbar,
  List,
  ListItem,
  type PanelContext
} from 'orca'
import type {} from './bridge.ts'
import type { View, Action, Bot, Chat, Delivery } from './model.ts'
import { words } from './words.ts'

const view = atom<View | null>(null),
  error = atom(false),
  busy = atom(false),
  settings = atom(false),
  confirm = atom('')
const bots = atom<Bot[]>([]),
  chats = atom<Chat[]>([]),
  bot = atom(''),
  chat = atom('')
const search = atom(''),
  filter = atom('all'),
  selected = atom(0),
  auto = atom(false),
  summary = atom(''),
  share = atom('')
const tr = (cn: string, en: string) => (env.locale.startsWith('zh') ? cn : en)
let revision = 0
function clear() {
  set(selected, 0)
  set(summary, '')
  set(share, '')
  set(auto, false)
  set(confirm, '')
}
function display(s: View) {
  const current = read(selected)
  if (
    current &&
    read(view)?.tasks.find((t) => t.n === current)?.turn !==
      s.tasks.find((t) => t.n === current)?.turn
  )
    clear()
  if (read(view)?.epoch !== s.epoch) {
    clear()
    set(chat, '')
    set(bot, '')
    set(bots, [])
    set(chats, [])
    set(search, '')
    set(settings, false)
  }
  set(view, s)
}
async function load() {
  const r = ++revision
  try {
    const s = await plugin.request('view')
    if (r === revision) display(s)
  } catch {
    set(error, true)
  }
}
export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(plugin.on('refresh', load))
  void load()
}
async function run(fn: () => Promise<void>) {
  if (read(busy)) return
  set(error, false)
  set(busy, true)
  try {
    await fn()
  } catch {
    set(error, true)
  } finally {
    set(busy, false)
  }
}
function change(v: View, op: Action['op'], args: Partial<Action> = {}) {
  return run(async () => {
    const s = await plugin.request('change', { epoch: v.epoch, op, ...args })
    ++revision
    display(s)
    clear()
  })
}
function delivery(d: Delivery) {
  return {
    none: '—',
    queued: tr('待发送', 'Queued'),
    sending: tr('发送中', 'Sending'),
    accepted: tr('微信接口已接收', 'WeChat accepted'),
    unknown: tr('投递未知', 'Delivery unknown'),
    rejected: tr('投递失败', 'Rejected')
  }[d]
}
function permissions(v: View) {
  const waiting = read(busy)
  const choose = () =>
    run(async () => {
      set(bot, '')
      set(chat, '')
      set(chats, [])
      const list = await plugin.request('bots')
      set(bots, list)
      if (!list.length) set(error, true)
    })
  return (
    <Stack gap="md">
      <Heading level={3}>{tr('授权范围', 'Access')}</Heading>
      <Text muted size="sm">
        {tr(
          '只选本人专用聊天。微信交办逐条在电脑确认，Bot 保留原有权限。',
          'Use dedicated chats only. Review each request here. Bots retain their existing permissions.'
        )}
      </Text>
      {!!v.routes.length && (
        <Select
          label={tr('默认 Bot', 'Default Bot')}
          value={v.routes[0].chat.id}
          options={v.routes.map(({ bot, chat }) => ({
            value: chat.id,
            label: bot.name + ' · ' + (chat.title || chat.id.slice(0, 8))
          }))}
          onChange={(id) => change(v, 'default', { id })}
        />
      )}
      {v.routes.map(({ bot, chat }) => (
        <Row justify="between" wrap>
          <Text size="sm" truncate>
            {bot.name + ' · ' + (chat.title || chat.id.slice(0, 8))}
          </Text>
          <Button
            size="xs"
            variant="ghost"
            tone="danger"
            onPress={() =>
              read(confirm) === chat.id
                ? change(v, 'revoke', { id: chat.id })
                : set(confirm, chat.id)
            }
          >
            {read(confirm) === chat.id
              ? tr('确认移除含任务', 'Remove with tasks')
              : tr('撤销', 'Revoke')}
          </Button>
        </Row>
      ))}
      <Box border radius="md" padding="md" gap="sm">
        <Button icon="bot" disabled={waiting} onPress={choose}>
          {tr('读取本机 Bot', 'List local Bots')}
        </Button>
        {read(bots).length > 0 && (
          <Select
            label="Bot"
            value={read(bot)}
            placeholder={tr('选择 Bot', 'Choose Bot')}
            options={read(bots).map((b) => ({ value: b.id, label: b.name }))}
            onChange={(id) => {
              set(bot, id)
              set(chat, '')
              set(chats, [])
            }}
          />
        )}
        {read(bot) && (
          <Button
            disabled={waiting}
            onPress={() =>
              run(async () => {
                const list = await plugin.request('chats', read(bot))
                set(chats, list)
                set(chat, '')
                if (!list.length) set(error, true)
              })
            }
          >
            {tr('列出所选 Bot 聊天', 'List selected Bot chats')}
          </Button>
        )}
        {read(chats).length > 0 && (
          <Select
            label={tr('专用聊天', 'Dedicated chat')}
            value={read(chat)}
            options={read(chats).map((c) => ({
              value: c.id,
              label: (c.title || tr('未命名', 'Untitled')) + ' · ' + c.id.slice(0, 8),
              disabled: v.routes.some((r) => r.chat.id === c.id)
            }))}
            onChange={(id) => set(chat, id)}
          />
        )}
        {read(chat) && (
          <Button
            tone="accent"
            disabled={waiting}
            onPress={() =>
              change(v, 'grant', { bot: read(bot), id: read(chat), value: tr('zh', 'en') }).then(
                () => set(chat, '')
              )
            }
          >
            {tr('授权此聊天', 'Grant this chat')}
          </Button>
        )}
        <Text size="xs" muted>
          {tr(
            '请先在 Bot 中新建独立聊天。列表请求会返回预览，插件只保留名称与标识。',
            'Create a separate non-Home chat first. The CLI includes previews. Only titles and IDs are retained.'
          )}
        </Text>
      </Box>
      {v.routes.length > 0 && (
        <Select
          label={tr('微信提示语言', 'WeChat language')}
          value={v.zh ? 'zh' : 'en'}
          options={[
            { value: 'zh', label: '简体中文' },
            { value: 'en', label: 'English' }
          ]}
          onChange={(value) => change(v, 'zh', { value })}
        />
      )}
      {v.bound && (
        <Button
          tone="danger"
          variant="outline"
          disabled={waiting}
          onPress={() => (read(confirm) === 'erase' ? change(v, 'unlink') : set(confirm, 'erase'))}
        >
          {read(confirm) === 'erase'
            ? tr('确认清除本地绑定和队列', 'Clear local binding and queue')
            : tr('解除绑定', 'Unlink')}
        </Button>
      )}
    </Stack>
  )
}
function desktop(v: View) {
  const routes = v.routes.filter((r) => !v.tasks.some((t) => t.route.chat.id === r.chat.id))
  return (
    <Collapsible title={tr('带到微信', 'Follow on WeChat')}>
      <Stack gap="sm">
        <Text size="sm" muted>
          {tr(
            '只发送你填写的摘要，以后引用可继续。不会同步聊天历史。',
            'Only your summary will be shared. Quote it to follow up. No history sync.'
          )}
        </Text>
        {!routes.length ? (
          <Text>{tr('请在设置授权另一条聊天。', 'Grant another chat in settings.')}</Text>
        ) : (
          <Select
            label={tr('聊天', 'Chat')}
            options={routes.map((r) => ({
              value: r.chat.id,
              label: r.bot.name + ' · ' + r.chat.title
            }))}
            value={read(share)}
            onChange={(id) => {
              clear()
              set(share, id)
            }}
          />
        )}
        {read(share) && (
          <Textarea
            rows={3}
            maxLength={600}
            label={tr('将发送的摘要', 'Summary to share')}
            value={read(summary)}
            onChange={(x) => set(summary, x)}
          />
        )}
        {read(share) && (
          <Button
            disabled={read(busy) || !read(summary).trim()}
            onPress={() => change(v, 'share', { id: read(share), value: read(summary) })}
          >
            {tr('确认并发送', 'Confirm and send')}
          </Button>
        )}
      </Stack>
    </Collapsible>
  )
}
function detail(v: View, t: View['tasks'][number]) {
  const args = { n: t.n, turn: t.turn },
    disabled = v.paused || v.expired || read(busy)
  const review = t.phase === 'review',
    uncertain = t.phase === 'uncertain'
  const resolved = !['review', 'dispatching', 'accepted', 'blocked'].includes(t.phase)
  return (
    <Box padding="sm" gap="sm" background="muted" radius="md">
      {t.input && <Text size="sm">{t.input}</Text>}
      {t.files.length > 0 && (
        <Text size="sm" muted>
          {tr(
            '在「配对与文件」下载，文件不会转交 Bot。',
            'Download in Pair & Files. Files stay out of Bot prompts.'
          ) +
            ' ' +
            t.files.join(' · ')}
        </Text>
      )}
      {review && !!t.input && (
        <Stack gap="sm">
          <Text size="xs" muted>
            {tr(
              '仅将上方文字作为请求发送至所选 Bot。命令行参数可能短暂可见。',
              'Send the text above to this Bot. Local process arguments can briefly expose it.'
            )}
          </Text>
          <Switch
            label={tr('自动回传本轮可核实的回复', 'Share this verified reply automatically')}
            checked={read(auto)}
            onChange={(x) => set(auto, x)}
          />
          <Button
            tone="accent"
            disabled={disabled}
            onPress={() => change(v, 'review', { ...args, auto: read(auto) })}
          >
            {tr('确认交给 ', 'Send to ') + t.route.bot.name}
          </Button>
        </Stack>
      )}
      {t.answer && <Text size="sm">{t.answer.slice(0, 2800)}</Text>}
      {t.answer && t.answer.length > 2800 && (
        <Text muted>
          {tr(
            '预览已截断，完整内容请打开原聊天。',
            'Preview clipped. Open the original chat for details.'
          )}
        </Text>
      )}
      {uncertain && t.canCheck && (
        <Button disabled={disabled} onPress={() => change(v, 'retryWait', args)}>
          {tr('重查已有回执', 'Recheck existing receipt')}
        </Button>
      )}
      {resolved && (
        <Stack gap="xs">
          <Textarea
            label={tr('手写或审核后发送', 'Review or write a result')}
            rows={3}
            value={read(summary)}
            maxLength={3000}
            onChange={(x) => set(summary, x)}
          />
          <Row wrap>
            <Button
              size="sm"
              disabled={disabled || !read(summary).trim()}
              onPress={() => change(v, 'publish', { ...args, value: read(summary) })}
            >
              {tr('发送回复', 'Share reply')}
            </Button>
            <Button
              size="sm"
              disabled={disabled || !read(summary).trim()}
              onPress={() => change(v, 'finish', { ...args, value: read(summary) })}
            >
              {tr('确认完成并发送', 'Confirm done & send')}
            </Button>
          </Row>
        </Stack>
      )}
      <Row wrap justify="between">
        <Button
          size="xs"
          variant="ghost"
          icon="open-external"
          onPress={() => change(v, 'open', args)}
        >
          {tr('原聊天', 'Open chat')}
        </Button>
        {review || uncertain ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={disabled}
            onPress={() => change(v, 'dismiss', args)}
          >
            {tr('跳过', 'Dismiss')}
          </Button>
        ) : (
          resolved && (
            <Button
              size="xs"
              tone="danger"
              variant="ghost"
              disabled={disabled}
              onPress={() =>
                read(confirm) === 'remove' ? change(v, 'forget', args) : set(confirm, 'remove')
              }
            >
              {read(confirm) === 'remove'
                ? tr('确认移除', 'Confirm removal')
                : tr('移除', 'Remove')}
            </Button>
          )
        )}
      </Row>
    </Box>
  )
}
function taskList(v: View) {
  const q = read(search).trim().toLowerCase(),
    tab = read(filter)
  const rows = v.tasks
    .filter((t) => {
      const group =
        ['review', 'blocked', 'failed', 'uncertain'].includes(t.phase) ||
        ['unknown', 'rejected'].includes(t.delivery)
          ? 'attention'
          : ['dispatching', 'accepted', 'shared'].includes(t.phase)
            ? 'active'
            : 'recent'
      return (
        (tab === 'all' || tab === group) &&
        ('#' + t.n + ' ' + t.title + ' ' + t.route.bot.name).toLowerCase().includes(q)
      )
    })
    .sort((a, b) => b.updated - a.updated)
  return (
    <Stack gap="sm">
      <Tabs
        label={tr('任务状态', 'Filter')}
        value={tab}
        onChange={(x) => {
          clear()
          set(filter, x)
        }}
      >
        <Tab value="all" label={tr('全部', 'All')} />
        <Tab value="attention" label={tr('待处理', 'Review')} />
        <Tab value="active" label={tr('进行中', 'Active')} />
        <Tab value="recent" label={tr('已结束', 'Ended')} />
      </Tabs>
      <Input
        type="search"
        label={tr('搜索任务', 'Find tasks')}
        labelHidden
        placeholder={tr('搜索标题、Bot 或 #任务号', 'Search title, Bot or #number')}
        value={read(search)}
        onChange={(x) => {
          clear()
          set(search, x)
        }}
      />
      <Row justify="between">
        <Text size="xs" muted>
          {tr('最近任务', 'Recent tasks')}
        </Text>
        <Badge>{String(rows.length)}</Badge>
      </Row>
      {!rows.length ? (
        <EmptyState
          icon="file-text"
          title={q ? tr('没有匹配任务', 'No matches') : tr('暂无任务', 'No tasks here')}
          description={tr(
            '从微信发来一句话，或从电脑带走任务。',
            'Send a message or share a task from here.'
          )}
        />
      ) : (
        <List label={tr('任务', 'Tasks')}>
          {rows.map((t) => (
            <ListItem>
              <Stack gap="xs">
                <Collapsible
                  title={'#' + t.n + '  ' + t.title}
                  description={
                    t.route.bot.name + ' · ' + words[t.phase][tr('zh', 'en') === 'zh' ? 0 : 1]
                  }
                  open={read(selected) === t.n}
                  onChange={(open) => {
                    clear()
                    if (open) {
                      set(selected, t.n)
                      set(summary, t.answer && t.answer.length <= 3000 ? t.answer : '')
                    }
                  }}
                >
                  {read(selected) === t.n && detail(v, t)}
                </Collapsible>
                <Row justify="between" wrap>
                  <Text
                    size="xs"
                    muted={!['rejected', 'unknown'].includes(t.delivery)}
                    tone={['rejected', 'unknown'].includes(t.delivery) ? 'warning' : 'neutral'}
                  >
                    {delivery(t.delivery)}
                  </Text>
                  <RelativeTime at={t.updated} muted />
                </Row>
              </Stack>
            </ListItem>
          ))}
        </List>
      )}
      <Separator />
      {desktop(v)}
    </Stack>
  )
}
export default function Panel() {
  const v = read(view)
  const problem = read(error) && (
    <Callout tone="warning" title={tr('操作未完成', 'Action unavailable')}>
      <Text size="sm">
        {tr(
          '检查系统钥匙串、Orca CLI、可用的非主页聊天和连接。',
          'Check keyring, local CLI, non-Home chats and connection.'
        )}
      </Text>
      <Button
        size="xs"
        onPress={() => {
          set(error, false)
          void load()
        }}
      >
        {tr('刷新', 'Refresh')}
      </Button>
    </Callout>
  )
  if (!v) return <Stack>{problem || <Spinner label={tr('读取连接', 'Loading')} />}</Stack>
  if (v.locked)
    return (
      <Callout tone="danger" title={tr('接收已停止', 'Reception stopped')}>
        {tr(
          '无法安全读写加密状态。请检查系统钥匙串和存储空间，然后重新启用插件。',
          'Cannot access encrypted state. Check keyring and disk space, then re-enable.'
        )}
      </Callout>
    )
  const status = !v.bound
    ? tr('未配对', 'Unpaired')
    : v.expired
      ? tr('身份失效', 'Expired')
      : v.paused
        ? tr('已暂停', 'Paused')
        : !v.online
          ? tr('连接中', 'Connecting')
          : v.verified
            ? tr('已连接', 'Connected')
            : v.tested
              ? tr('待核实', 'Verify')
              : tr('待测试', 'Test')
  const prefs = read(settings) || !v.routes.length
  return (
    <Stack gap="md">
      <Row justify="between" wrap>
        <Row gap="sm">
          <Heading level={2}>{tr('微信', 'WeChat')}</Heading>
          <Badge tone={v.online && v.verified ? 'success' : v.expired ? 'danger' : 'neutral'}>
            {status}
          </Badge>
        </Row>
        <Toolbar label={tr('连接', 'Connection')} gap="xs">
          {v.bound && !v.expired && (
            <IconButton
              icon={v.paused ? 'play' : 'pause'}
              label={v.paused ? tr('恢复', 'Resume') : tr('暂停', 'Pause')}
              disabled={read(busy)}
              onPress={() => change(v, v.paused ? 'resume' : 'pause')}
            />
          )}
          <IconButton
            icon={read(settings) ? 'close' : 'settings'}
            label={tr('设置', 'Settings')}
            onPress={() => {
              clear()
              set(settings, !read(settings))
            }}
          />
        </Toolbar>
      </Row>
      {problem}
      {v.expired && (
        <Callout tone="warning">
          {tr('请在设置解除旧绑定，再重新配对。', 'Unlink in settings before pairing again.')}
        </Callout>
      )}
      {!v.bound && v.routes.length > 0 && (
        <Callout icon="link" title={tr('打开「配对与文件」扫码', 'Open Pair & Files to scan')}>
          <Text>
            {tr(
              '确认本人扫码后，在手机发「测试」。',
              'Confirm on desktop, then send ping from your phone.'
            )}
          </Text>
        </Callout>
      )}
      {v.bound && !v.verified && !v.expired && (
        <Text muted>
          {tr('从手机发「测试」，检查两端回复。', 'Send ping and check your phone for the reply.') +
            ' · ' +
            delivery(v.delivery)}
        </Text>
      )}
      {v.bound && v.tested && !v.verified && !v.expired && !v.paused && (
        <Button onPress={() => change(v, 'verify')}>
          {tr('已在手机收到回复', 'I received the reply')}
        </Button>
      )}
      {prefs ? (
        permissions(v)
      ) : v.bound ? (
        taskList(v)
      ) : (
        <Button onPress={() => set(settings, true)}>{tr('调整授权', 'Manage access')}</Button>
      )}
      {!v.bound && (
        <Text muted size="xs">
          {tr('社区独立维护 · 非官方插件', 'Independent community plugin')}
        </Text>
      )}
    </Stack>
  )
}
