import { SearchOutlined } from '@ant-design/icons';
import { Alert, App as AntApp, Button, Card, Drawer, Empty, Form, Input, Modal, Space, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { ApiRequestError, type DeviceCreateRequest, type DiscoveryCandidate } from '../api.js';
import { containDialogTabFocus } from './focusManagement.js';

const { Text } = Typography;

export interface DiscoveryDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly candidates: readonly DiscoveryCandidate[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onDiscover: () => Promise<readonly DiscoveryCandidate[]>;
  readonly onRegister: (request: DeviceCreateRequest) => Promise<void>;
}

function safeMessage(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'The local server could not complete this change.';
}

export function DiscoveryDrawer({ open, onClose, candidates, loading, error, onDiscover, onRegister }: DiscoveryDrawerProps) {
  const { message } = AntApp.useApp();
  const [results, setResults] = useState(candidates);
  const [registrationCandidate, setRegistrationCandidate] = useState<DiscoveryCandidate | null>(null);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);

  useEffect(() => setResults(candidates), [candidates]);

  const scan = async () => {
    try {
      setResults(await onDiscover());
    } catch {
      setResults([]);
    }
  };

  const register = async (values: { readonly name: string }) => {
    if (!registrationCandidate) return;
    setRegistering(true);
    setRegistrationError(null);
    try {
      await onRegister({ candidateId: registrationCandidate.id, name: values.name.trim() });
      setResults(current => current.filter(candidate => candidate.id !== registrationCandidate.id));
      setRegistrationCandidate(null);
      message.success(`${values.name.trim()} registered`);
    } catch (requestError) {
      setRegistrationError(safeMessage(requestError));
    } finally {
      setRegistering(false);
    }
  };

  return (
    <>
      <Drawer title="Discover devices" open={open} onClose={onClose} placement="right" size={420} classNames={{ section: 'glass-drawer-section' }} onKeyDown={containDialogTabFocus}>
        <div className="discovery-drawer-content">
          <div className="discovery-intro">
            <span className="discovery-icon" aria-hidden="true"><SearchOutlined /></span>
            <div>
              <h2>Find local lights</h2>
              <Text className="secondary-copy">Scan the authorized local network, then register only the devices you recognize.</Text>
            </div>
          </div>

          <Button type="primary" icon={<SearchOutlined aria-hidden="true" />} onClick={() => void scan()} loading={loading}>
            Scan local network
          </Button>

          {error && <Alert type="error" showIcon title="Discovery failed" description={error} />}
          {loading && <Card className="discovery-progress"><Text>Scanning the local network…</Text></Card>}

          {!loading && results.length === 0 ? (
            <Empty className="discovery-empty" image={Empty.PRESENTED_IMAGE_SIMPLE} description={error ? 'No candidates are available while discovery is failing.' : 'No candidates found yet. Start a scan when you are ready.'} />
          ) : (
            <div className="candidate-list" aria-label="Discovered candidates">
              {results.map(candidate => (
                <Card key={candidate.id} className="candidate-card" size="small">
                  <div className="candidate-heading">
                    <div>
                      <h3>{candidate.name}</h3>
                      <Text className="secondary-copy">{candidate.model}</Text>
                    </div>
                    <Tag color="processing">Candidate</Tag>
                  </div>
                  <Button className="candidate-register" onClick={() => { setRegistrationError(null); setRegistrationCandidate(candidate); }}>
                    Register {candidate.name}
                  </Button>
                </Card>
              ))}
            </div>
          )}
          <div className="private-record-note">Private network addresses and pairing material are never shown here.</div>
        </div>
      </Drawer>

      <Modal
        title="Register authorized device"
        open={registrationCandidate !== null}
        onCancel={() => setRegistrationCandidate(null)}
        footer={null}
        destroyOnHidden
        classNames={{ container: 'glass-modal-container' }}
        modalRender={node => <div style={{ display: 'contents' }} onKeyDown={containDialogTabFocus}>{node}</div>}
      >
        <Form key={registrationCandidate?.id ?? 'candidate-registration'} layout="vertical" initialValues={{ name: registrationCandidate?.name ?? '' }} onFinish={values => void register(values)}>
          <p className="dialog-description">Confirm the device name. Existing local pairing information is reused.</p>
          {registrationError && <Alert className="dialog-error" type="error" showIcon title="Registration failed" description={registrationError} />}
          <Form.Item name="name" label="Device name" rules={[{ required: true, whitespace: true, message: 'Enter a device name.' }, { max: 48, message: 'Device names can contain up to 48 characters.' }]}>
            <Input autoFocus maxLength={48} />
          </Form.Item>
          <Space className="dialog-actions">
            <Button onClick={() => setRegistrationCandidate(null)}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={registering}>Register device</Button>
          </Space>
        </Form>
      </Modal>
    </>
  );
}
