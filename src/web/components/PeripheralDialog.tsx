import { Alert, Button, Form, Input, Modal, Space } from 'antd';
import { useRef, useState } from 'react';
import { ApiRequestError } from '../api.js';
import { containDialogTabFocus } from './focusManagement.js';

export interface PeripheralDialogAction {
  readonly title: string;
  readonly description?: string;
  readonly actionLabel: string;
  readonly name?: { readonly label: string; readonly initial: string };
  readonly confirm: (name: string) => Promise<unknown>;
}

interface PeripheralDialogProps {
  readonly action: PeripheralDialogAction | null;
  readonly blocked?: string;
  readonly onClose: () => void;
  readonly afterClose?: () => void;
}

export function peripheralError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return 'The local server could not complete this request.';
  if (error.code === 'candidate_stale' || error.code === 'candidate_not_found') {
    return 'This discovery candidate has expired. Choose a candidate from the current list.';
  }
  if (error.code === 'peripheral_already_registered') return 'This keyboard is already registered.';
  return error.message;
}

export function PeripheralDialog({ action, blocked, onClose, afterClose }: PeripheralDialogProps) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);

  const submit = async (name = '') => {
    if (!action || blocked || locked.current) return;
    locked.current = true;
    setWorking(true);
    setError(null);
    try {
      await action.confirm(name.trim());
      onClose();
    } catch (requestError) {
      setError(peripheralError(requestError));
    } finally {
      locked.current = false;
      setWorking(false);
    }
  };

  const buttons = (
    <Space className="dialog-actions" wrap>
      <Button autoFocus={!action?.name} disabled={working} onClick={onClose}>Cancel</Button>
      <Button
        type="primary"
        danger={!action?.name}
        htmlType={action?.name ? 'submit' : 'button'}
        onClick={action?.name ? undefined : () => void submit()}
        loading={working}
        disabled={Boolean(blocked)}
      >
        {action?.actionLabel}
      </Button>
    </Space>
  );

  return (
    <Modal
      title={action?.title}
      open={action !== null}
      onCancel={() => { if (!locked.current) onClose(); }}
      afterClose={() => { setError(null); afterClose?.(); }}
      closable={!working}
      keyboard={!working}
      footer={null}
      destroyOnHidden
      classNames={{ container: 'glass-modal-container peripheral-modal' }}
      modalRender={node => <div className="peripheral-modal-content" onKeyDown={containDialogTabFocus}>{node}</div>}
    >
      {action?.description && <p className="dialog-description">{action.description}</p>}
      {(error || blocked) && <Alert className="dialog-error" type="error" showIcon title={error ?? blocked} />}
      {action?.name ? (
        <Form<{ name: string }> layout="vertical" initialValues={{ name: action.name.initial }} onFinish={values => void submit(values.name)}>
          <Form.Item name="name" label={action.name.label} rules={[
            { required: true, whitespace: true, message: 'Enter a name.' },
            { max: 64, message: 'Use at most 64 characters.' },
            { pattern: /^[^\p{Cc}]+$/u, message: 'Use printable characters in the name.' },
          ]}>
            <Input autoFocus maxLength={64} disabled={working} />
          </Form.Item>
          {buttons}
        </Form>
      ) : buttons}
    </Modal>
  );
}
