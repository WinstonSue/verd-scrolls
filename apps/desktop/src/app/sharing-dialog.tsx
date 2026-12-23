import { useEffect, useRef, useState } from 'react';
import type { SharingStatus, SharingCommand } from '../../electron/sharing';
import './sharing-dialog.scss';
export function SharingDialog({ close }: { close(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<SharingStatus>();
  const [ip, setIp] = useState('');
  const [editable, setEditable] = useState(false);
  const [invitation, setInvitation] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(cmd: SharingCommand) {
    setBusy(true);
    setMessage('');
    try {
      const next = await window.electronAPI.sharing(cmd);
      setStatus(next);
      if (cmd.op === 'connect') {
        setCode('');
        setInvitation('');
        setMessage('已连接，请在工作区列表中打开远程工作区。');
      }
      if (cmd.op === 'recover') setMessage('草稿已保存到主机。');
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    ref.current?.showModal();
    void run({ op: 'status' });
  }, []);
  return (
    <dialog className="desktop-sharing" ref={ref} onCancel={close}>
      <header>
        <strong>共享与连接电脑</strong>
        <button onClick={close} aria-label="关闭">
          ×
        </button>
      </header>
      <fieldset disabled={busy}>
        {status?.workspace && (
          <section>
            <h3>共享当前工作区 · {status.workspace}</h3>
            {status.resume && (
              <div>
                <span>上次授权 · {status.resume}</span>
                <button onClick={() => run({ op: 'resume' })}>
                  恢复上次共享
                </button>
              </div>
            )}
            <p>仅在可信网络开启。请将连接信息和一次性配对码交给自己的电脑。</p>
            <div>
              <select
                aria-label="监听地址"
                value={status.ip || ip || status.addresses[0]}
                disabled={!!status.ip}
                onChange={(e) => setIp(e.target.value)}
              >
                {status.addresses.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <label>
                <input
                  type="checkbox"
                  checked={editable}
                  onChange={(e) => setEditable(e.target.checked)}
                />
                允许编辑
              </label>
              <button
                disabled={!status.addresses.length}
                onClick={() =>
                  run({ op: 'invite', ip: ip || status.addresses[0], editable })
                }
              >
                生成邀请
              </button>
            </div>
            {!status.addresses.length && <p>没有可用的 IPv4 网络地址。</p>}
            {status.invitation && (
              <>
                <input
                  aria-label="连接信息"
                  readOnly
                  value={status.invitation}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <div>
                  <button
                    onClick={() =>
                      navigator.clipboard.writeText(status.invitation!).then(
                        () => setMessage('已复制连接信息'),
                        () => setMessage('请选中连接信息并手动复制'),
                      )
                    }
                  >
                    复制连接信息
                  </button>
                  <strong>{status.code}</strong>五分钟内有效
                </div>
              </>
            )}
          </section>
        )}
        {status?.ip && (
          <section>
            <h3>正在共享 · {status.rooms.join('、')}</h3>
            {status.devices.map((d) => (
              <div key={d.id}>
                {d.name} · {d.workspace} · {d.editable ? '编辑' : '只读'}
                <button onClick={() => run({ op: 'revoke', id: d.id })}>
                  撤销
                </button>
              </div>
            ))}
            <div>
              <button onClick={() => run({ op: 'status' })}>刷新设备</button>
              <button onClick={() => run({ op: 'stop' })}>暂停全部共享</button>
            </div>
          </section>
        )}
        <section>
          <h3>连接其他电脑</h3>
          <input
            aria-label="主机连接信息"
            placeholder="粘贴主机上的连接信息"
            value={invitation}
            onChange={(e) => setInvitation(e.target.value)}
          />
          <div>
            <input
              aria-label="一次性配对码"
              placeholder="8 位配对码"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button
              disabled={!invitation || !/^\d{8}$/.test(code)}
              onClick={() => run({ op: 'connect', invitation, code })}
            >
              连接并请求授权
            </button>
          </div>
        </section>
        {!!status?.drafts.length && (
          <section>
            <h3>未确认的本机草稿</h3>
            {status.drafts.map((id, i) => (
              <div key={id}>
                草稿 {i + 1}
                <button onClick={() => run({ op: 'export', id })}>导出</button>
                <button onClick={() => run({ op: 'recover', id })}>
                  核对并重试保存
                </button>
              </div>
            ))}
          </section>
        )}
      </fieldset>
      <footer role="status">
        {busy ? '正在处理，请检查主机上的确认窗口…' : message}
      </footer>
    </dialog>
  );
}
