import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, EditOutlined, HeartFilled, HeartOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, App as AntApp, Button, Card, Drawer, Empty, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Tabs, Tag } from 'antd';
import { useEffect, useState } from 'react';
import type { Device, Group, GroupMember, LightingMode, PeripheralRegistration, Preset, RgbColor } from '../../shared/contracts.js';
import { ApiRequestError, type GroupCreateRequest, type PresetCreateRequest } from '../api.js';
import { formatHexColor, parseHexColor } from '../lighting.js';
import { containDialogTabFocus } from './focusManagement.js';

export type ManagementTab = 'devices' | 'groups' | 'presets';

interface GroupDraft {
  readonly id?: string;
  readonly name: string;
  readonly members: readonly GroupMember[];
}

interface PresetDraft {
  readonly id?: string;
  readonly name: string;
  readonly category: Preset['category'];
  readonly mode: LightingMode;
  readonly color: string;
  readonly brightness: number;
  readonly temperature: number;
}

type PresetFormValues = PresetDraft;

export interface ManagementDialogsProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly initialTab: ManagementTab;
  readonly devices: readonly Device[];
  readonly keyboards: readonly PeripheralRegistration[];
  readonly groups: readonly Group[];
  readonly presets: readonly Preset[];
  readonly favoriteDeviceIds: readonly string[];
  readonly onRenameDevice: (id: string, name: string) => Promise<void>;
  readonly onDeleteDevice: (id: string) => Promise<void>;
  readonly onSaveGroup: (id: string | undefined, body: GroupCreateRequest) => Promise<void>;
  readonly onDeleteGroup: (id: string) => Promise<void>;
  readonly onSavePreset: (id: string | undefined, body: PresetCreateRequest) => Promise<void>;
  readonly onDeletePreset: (id: string) => Promise<void>;
  readonly onToggleFavorite: (id: string) => Promise<void>;
}

function safeMessage(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'The local server could not complete this change.';
}

function presetDraft(preset?: Preset): PresetDraft {
  if (!preset) return { name: '', category: 'preset', mode: 'colour', color: '#FFFFFF', brightness: 100, temperature: 500 };
  return {
    id: preset.id,
    name: preset.name,
    category: preset.category,
    mode: preset.state.mode,
    color: preset.state.mode === 'colour' ? formatHexColor(preset.state.color) : '#FFFFFF',
    brightness: Math.max(1, Math.min(100, Math.round(preset.state.brightness / 10))),
    temperature: preset.state.mode === 'white' ? preset.state.temperature : 500,
  };
}

function presetState(values: PresetFormValues): PresetCreateRequest['state'] {
  const brightness = Math.round(values.brightness * 10);
  if (values.mode === 'white') {
    return { power: true, mode: 'white', brightness, temperature: Math.round(values.temperature) };
  }
  const color = parseHexColor(values.color) as RgbColor;
  return { power: true, mode: 'colour', color, brightness };
}

function DeviceManagement({
  devices, favoriteDeviceIds, onRenameDevice, onDeleteDevice, onToggleFavorite, reportError,
}: Pick<ManagementDialogsProps, 'devices' | 'favoriteDeviceIds' | 'onRenameDevice' | 'onDeleteDevice' | 'onToggleFavorite'> & { readonly reportError: (error: unknown) => void }) {
  const { message } = AntApp.useApp();
  const [deviceDraft, setDeviceDraft] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const rename = async (values: { readonly name: string }) => {
    if (!deviceDraft) return;
    setBusy(true);
    setEditorError(null);
    try {
      await onRenameDevice(deviceDraft.id, values.name.trim());
      setDeviceDraft(null);
      message.success('Device name updated');
    } catch (error) {
      setEditorError(safeMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (device: Device) => {
    setBusy(true);
    try {
      await onDeleteDevice(device.id);
      message.success(`${device.name} removed`);
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  const toggleFavorite = async (device: Device) => {
    setBusy(true);
    try {
      await onToggleFavorite(device.id);
      message.success(favoriteDeviceIds.includes(device.id) ? 'Device removed from favorites' : 'Device marked as favorite');
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="management-list" aria-label="Registered devices">
      {devices.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No registered devices" /> : devices.map(device => {
        const favorite = favoriteDeviceIds.includes(device.id);
        return (
          <Card key={device.id} size="small" className="management-item">
            <div className="management-item-heading">
              <div><h3>{device.name}</h3><span>{device.model}</span></div>
              <Tag color={device.availability === 'online' ? 'success' : device.availability === 'offline' ? 'error' : 'default'}>{device.availability}</Tag>
            </div>
            <div className="management-actions">
              <Button icon={favorite ? <HeartFilled aria-hidden="true" /> : <HeartOutlined aria-hidden="true" />} aria-pressed={favorite} aria-label={`${favorite ? 'Remove' : 'Mark'} ${device.name} as favorite`} disabled={busy} onClick={() => void toggleFavorite(device)}>
                {favorite ? 'Favorite' : 'Favorite'}
              </Button>
              <Button icon={<EditOutlined aria-hidden="true" />} aria-label={`Rename ${device.name}`} disabled={busy} onClick={() => { setEditorError(null); setDeviceDraft(device); }}>Rename</Button>
              <Popconfirm title={`Remove ${device.name}?`} description="This removes the local registration and does not reset or unlink the lamp." okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => void remove(device)}>
                <Button danger icon={<DeleteOutlined aria-hidden="true" />} aria-label={`Remove ${device.name}`} disabled={busy}>Remove</Button>
              </Popconfirm>
            </div>
          </Card>
        );
      })}

      <Modal title="Rename device" open={deviceDraft !== null} onCancel={() => setDeviceDraft(null)} footer={null} destroyOnHidden classNames={{ container: 'glass-modal-container' }} modalRender={node => <div style={{ display: 'contents' }} onKeyDown={containDialogTabFocus}>{node}</div>}>
        {deviceDraft && <Form key={deviceDraft.id} layout="vertical" initialValues={{ name: deviceDraft.name }} onFinish={values => void rename(values)}>
          {editorError && <Alert className="dialog-error" type="error" showIcon title="Rename failed" description={editorError} />}
          <Form.Item name="name" label="Device name" rules={[{ required: true, whitespace: true, message: 'Enter a device name.' }, { max: 48, message: 'Device names can contain up to 48 characters.' }]}>
            <Input autoFocus maxLength={48} />
          </Form.Item>
          <Space className="dialog-actions">
            <Button onClick={() => setDeviceDraft(null)}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={busy}>Save device name</Button>
          </Space>
        </Form>}
      </Modal>
    </div>
  );
}

function memberKey(member: GroupMember): string {
  return `${member.type}:${member.id}`;
}

function membersForGroup(group: Group): readonly GroupMember[] {
  return group.members ?? group.deviceIds.map(id => ({ type: 'lamp' as const, id }));
}

function GroupManagement({ devices, keyboards, groups, onSaveGroup, onDeleteGroup, reportError }: Pick<ManagementDialogsProps, 'devices' | 'keyboards' | 'groups' | 'onSaveGroup' | 'onDeleteGroup'> & { readonly reportError: (error: unknown) => void }) {
  const { message } = AntApp.useApp();
  const [draft, setDraft] = useState<GroupDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const save = async (values: { readonly name: string }) => {
    if (!draft) return;
    if (draft.members.length === 0) {
      setEditorError('Choose at least one lamp or keyboard for this group.');
      return;
    }
    setBusy(true);
    setEditorError(null);
    try {
      await onSaveGroup(draft.id, { name: values.name.trim(), members: draft.members.map(member => ({ ...member })) });
      setDraft(null);
      message.success(draft.id ? 'Group updated' : 'Group created');
    } catch (error) {
      setEditorError(safeMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const addMember = (value: string) => {
    if (!draft) return;
    const separator = value.indexOf(':');
    const type = value.slice(0, separator);
    const id = value.slice(separator + 1);
    if ((type !== 'lamp' && type !== 'keyboard') || !id) return;
    const member = { type, id } as GroupMember;
    if (!draft.members.some(item => memberKey(item) === memberKey(member))) {
      setDraft({ ...draft, members: [...draft.members, member] });
      setEditorError(null);
    }
  };

  const moveMember = (index: number, direction: -1 | 1) => {
    if (!draft) return;
    const destination = index + direction;
    if (destination < 0 || destination >= draft.members.length) return;
    const members = [...draft.members];
    [members[index], members[destination]] = [members[destination]!, members[index]!];
    setDraft({ ...draft, members });
  };

  const removeMember = (member: GroupMember) => {
    if (draft) setDraft({ ...draft, members: draft.members.filter(item => memberKey(item) !== memberKey(member)) });
  };

  const memberDetails = (member: GroupMember) => {
    if (member.type === 'lamp') {
      const device = devices.find(item => item.id === member.id);
      return { name: device?.name ?? 'Unavailable lamp', availability: device?.availability ?? 'offline' };
    }
    const keyboard = keyboards.find(item => item.id === member.id);
    return { name: keyboard?.name ?? 'Unavailable keyboard', availability: keyboard?.connectionState ?? 'unavailable' };
  };

  const availableMemberOptions = draft ? [
    {
      label: 'Lamps',
      options: devices.filter(device => !draft.members.some(member => member.type === 'lamp' && member.id === device.id))
        .map(device => ({ value: `lamp:${device.id}`, label: `${device.name} · Lamp · ${device.availability}` })),
    },
    {
      label: 'Keyboards',
      options: keyboards.filter(keyboard => !draft.members.some(member => member.type === 'keyboard' && member.id === keyboard.id))
        .map(keyboard => ({ value: `keyboard:${keyboard.id}`, label: `${keyboard.name} · Keyboard · ${keyboard.availability}` })),
    },
  ].filter(group => group.options.length > 0) : [];

  const remove = async (group: Group) => {
    setBusy(true);
    try {
      await onDeleteGroup(group.id);
      message.success(`${group.name} deleted`);
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="management-list" aria-label="Lighting groups">
      <div className="management-list-toolbar"><span>Groups contain ordered references to registered lamps and keyboards.</span><Button type="primary" icon={<PlusOutlined aria-hidden="true" />} onClick={() => { setEditorError(null); setDraft({ name: '', members: [] }); }}>Create group</Button></div>
      {groups.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No groups yet" /> : groups.map(group => (
        <Card key={group.id} size="small" className="management-item">
          <div className="management-item-heading"><div><h3>{group.name}</h3><span>{membersForGroup(group).length} {membersForGroup(group).length === 1 ? 'member' : 'members'}</span></div><Tag>{membersForGroup(group).length} {membersForGroup(group).length === 1 ? 'member' : 'members'}</Tag></div>
          <div className="group-member-summary" aria-label={`${group.name} members`}>
            {membersForGroup(group).map(member => {
              const details = memberDetails(member);
              return <div className="group-member-summary-row" key={memberKey(member)}>
                <span className="group-member-summary-name">{details.name}</span>
                <Tag className="group-member-type">{member.type === 'lamp' ? 'Lamp' : 'Keyboard'}</Tag>
                <Tag className="group-member-availability">{details.availability}</Tag>
              </div>;
            })}
          </div>
          <div className="management-actions">
            <Button icon={<EditOutlined aria-hidden="true" />} aria-label={`Edit ${group.name}`} disabled={busy} onClick={() => { setEditorError(null); setDraft({ id: group.id, name: group.name, members: membersForGroup(group).map(member => ({ ...member })) }); }}>Edit members</Button>
            <Popconfirm title={`Delete ${group.name}?`} description="The devices remain registered and are not changed." okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => void remove(group)}>
              <Button danger icon={<DeleteOutlined aria-hidden="true" />} aria-label={`Delete ${group.name}`} disabled={busy}>Delete</Button>
            </Popconfirm>
          </div>
        </Card>
      ))}
      <Modal title={draft?.id ? 'Edit group' : 'Create group'} open={draft !== null} onCancel={() => setDraft(null)} footer={null} destroyOnHidden classNames={{ container: 'glass-modal-container' }} modalRender={node => <div style={{ display: 'contents' }} onKeyDown={containDialogTabFocus}>{node}</div>}>
        {draft && <Form key={draft.id ?? 'new-group'} layout="vertical" initialValues={{ name: draft.name }} onFinish={values => void save(values)}>
          {editorError && <Alert className="dialog-error" type="error" showIcon title="Group change failed" description={editorError} />}
          <Form.Item name="name" label="Group name" rules={[{ required: true, whitespace: true, message: 'Enter a group name.' }, { max: 48, message: 'Group names can contain up to 48 characters.' }]}>
            <Input autoFocus maxLength={48} />
          </Form.Item>
          <div className="group-members-editor">
            <div className="group-members-editor-heading"><span>Group members · order is used for collective results</span><span>{draft.members.length} selected</span></div>
            <div className="group-member-list" role="list" aria-label="Ordered group members">
              {draft.members.map((member, index) => {
                const details = memberDetails(member);
                return <div className="group-member-row" role="listitem" aria-label={`${details.name}, ${member.type === 'lamp' ? 'lamp' : 'keyboard'}, ${details.availability}`} key={memberKey(member)}>
                  <div className="group-member-row-copy">
                    <span className="group-member-row-name">{details.name}</span>
                    <Tag className="group-member-type">{member.type === 'lamp' ? 'Lamp' : 'Keyboard'}</Tag>
                    <Tag className="group-member-availability">{details.availability}</Tag>
                  </div>
                  <div className="group-member-row-actions">
                    <Button icon={<ArrowUpOutlined aria-hidden="true" />} aria-label={`Move ${details.name} up`} disabled={busy || index === 0} onClick={() => moveMember(index, -1)} />
                    <Button icon={<ArrowDownOutlined aria-hidden="true" />} aria-label={`Move ${details.name} down`} disabled={busy || index === draft.members.length - 1} onClick={() => moveMember(index, 1)} />
                    <Button danger icon={<DeleteOutlined aria-hidden="true" />} aria-label={`Remove ${details.name} from group`} disabled={busy} onClick={() => removeMember(member)} />
                  </div>
                </div>;
              })}
              {draft.members.length === 0 && <p className="group-members-empty">Add at least one registered lamp or keyboard.</p>}
            </div>
            <label className="control-field-label" htmlFor="group-member-picker">Add a member</label>
            <Select
              id="group-member-picker"
              aria-label="Add group member"
              placeholder="Choose a lamp or keyboard"
              value={undefined}
              disabled={busy || availableMemberOptions.length === 0}
              options={availableMemberOptions}
              onChange={value => addMember(String(value))}
              virtual={false}
            />
          </div>
          <Space className="dialog-actions">
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={busy}>Save group</Button>
          </Space>
        </Form>}
      </Modal>
    </div>
  );
}

function PresetManagement({ presets, onSavePreset, onDeletePreset, reportError }: Pick<ManagementDialogsProps, 'presets' | 'onSavePreset' | 'onDeletePreset'> & { readonly reportError: (error: unknown) => void }) {
  const { message } = AntApp.useApp();
  const [draft, setDraft] = useState<PresetDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const save = async (values: PresetFormValues) => {
    if (!draft) return;
    const body: PresetCreateRequest = { name: values.name.trim(), category: values.category, state: presetState(values) };
    setBusy(true);
    setEditorError(null);
    try {
      await onSavePreset(draft.id, body);
      setDraft(null);
      message.success(draft.id ? 'Saved lighting updated' : 'Saved lighting created');
    } catch (error) {
      setEditorError(safeMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (preset: Preset) => {
    setBusy(true);
    try {
      await onDeletePreset(preset.id);
      message.success(`${preset.name} deleted`);
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="management-list" aria-label="Saved lighting">
      <div className="management-list-toolbar"><span>Saved presets and lighting favorites apply only when selected in Controls.</span><Button type="primary" icon={<PlusOutlined aria-hidden="true" />} onClick={() => { setEditorError(null); setDraft(presetDraft()); }}>New saved lighting</Button></div>
      {presets.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No saved lighting yet" /> : presets.map(preset => (
        <Card key={preset.id} size="small" className="management-item">
          <div className="management-item-heading"><div><h3>{preset.name}</h3><span>{preset.state.mode === 'colour' ? `${formatHexColor(preset.state.color)} · ${Math.round(preset.state.brightness / 10)}% brightness` : `White · ${preset.state.temperature} / 1000 · ${Math.round(preset.state.brightness / 10)}% brightness`}</span></div><Tag color={preset.category === 'favorite' ? 'processing' : undefined}>{preset.category === 'favorite' ? 'Lighting favorite' : 'Preset'}</Tag></div>
          <div className="management-actions">
            <Button icon={<EditOutlined aria-hidden="true" />} aria-label={`Edit ${preset.name}`} disabled={busy} onClick={() => { setEditorError(null); setDraft(presetDraft(preset)); }}>Edit</Button>
            <Popconfirm title={`Delete ${preset.name}?`} description="This only removes the saved lighting entry." okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => void remove(preset)}>
              <Button danger icon={<DeleteOutlined aria-hidden="true" />} aria-label={`Delete ${preset.name}`} disabled={busy}>Delete</Button>
            </Popconfirm>
          </div>
        </Card>
      ))}
      <PresetEditor draft={draft} busy={busy} error={editorError} onClose={() => setDraft(null)} onSave={values => void save(values)} />
    </div>
  );
}

function PresetEditor({ draft, busy, error, onClose, onSave }: { readonly draft: PresetDraft | null; readonly busy: boolean; readonly error: string | null; readonly onClose: () => void; readonly onSave: (values: PresetFormValues) => void }) {
  const [form] = Form.useForm<PresetFormValues>();
  const mode = Form.useWatch('mode', form) ?? draft?.mode ?? 'colour';

  return (
    <Modal title={draft?.id ? 'Edit saved lighting' : 'Create saved lighting'} open={draft !== null} onCancel={onClose} footer={null} destroyOnHidden classNames={{ container: 'glass-modal-container' }} modalRender={node => <div style={{ display: 'contents' }} onKeyDown={containDialogTabFocus}>{node}</div>}>
      {draft && <Form key={draft.id ?? 'new-preset'} form={form} layout="vertical" initialValues={draft} onFinish={values => onSave(values)}>
        {error && <Alert className="dialog-error" type="error" showIcon title="Saved lighting change failed" description={error} />}
        <Form.Item name="name" label="Saved lighting name" rules={[{ required: true, whitespace: true, message: 'Enter a name.' }, { max: 48, message: 'Names can contain up to 48 characters.' }]}>
          <Input autoFocus maxLength={48} />
        </Form.Item>
        <Form.Item name="category" label="Saved as" rules={[{ required: true }]}>
          <Radio.Group optionType="button" buttonStyle="solid" options={[{ value: 'preset', label: 'Preset' }, { value: 'favorite', label: 'Lighting favorite' }]} />
        </Form.Item>
        <Form.Item name="mode" label="Mode" rules={[{ required: true }]}>
          <Radio.Group optionType="button" buttonStyle="solid" options={[{ value: 'colour', label: 'Color' }, { value: 'white', label: 'White' }]} />
        </Form.Item>
        {mode === 'colour' ? <Form.Item name="color" label="HEX color" rules={[{ required: true, validator: async (_rule, value: string) => parseHexColor(value) ? Promise.resolve() : Promise.reject(new Error('Enter a six-digit HEX color.')) }]}>
          <Input maxLength={7} placeholder="#RRGGBB" />
        </Form.Item> : <Form.Item name="temperature" label="Relative temperature" rules={[{ required: true, type: 'number', min: 0, max: 1000 }]}>
          <InputNumber min={0} max={1000} className="management-number-input" />
        </Form.Item>}
        <Form.Item name="brightness" label="Brightness percent" rules={[{ required: true, type: 'number', min: 1, max: 100 }]}>
          <InputNumber min={1} max={100} className="management-number-input" />
        </Form.Item>
        <Space className="dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={busy}>Save lighting</Button>
        </Space>
      </Form>}
    </Modal>
  );
}

export function ManagementDialogs({
  open, onClose, initialTab, devices, keyboards, groups, presets, favoriteDeviceIds,
  onRenameDevice, onDeleteDevice, onSaveGroup, onDeleteGroup, onSavePreset, onDeletePreset, onToggleFavorite,
}: ManagementDialogsProps) {
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ManagementTab>(initialTab);

  useEffect(() => setActiveTab(initialTab), [initialTab, open]);

  const reportError = (requestError: unknown) => setError(safeMessage(requestError));
  const clearError = () => setError(null);
  const items = [
    { key: 'devices', label: `Devices · ${devices.length}`, children: <DeviceManagement devices={devices} favoriteDeviceIds={favoriteDeviceIds} onRenameDevice={onRenameDevice} onDeleteDevice={onDeleteDevice} onToggleFavorite={onToggleFavorite} reportError={reportError} /> },
    { key: 'groups', label: `Groups · ${groups.length}`, children: <GroupManagement devices={devices} keyboards={keyboards} groups={groups} onSaveGroup={onSaveGroup} onDeleteGroup={onDeleteGroup} reportError={reportError} /> },
    { key: 'presets', label: `Saved lighting · ${presets.length}`, children: <PresetManagement presets={presets} onSavePreset={onSavePreset} onDeletePreset={onDeletePreset} reportError={reportError} /> },
  ];

  return (
    <Drawer title="Manage lights" open={open} onClose={onClose} placement="right" size={540} classNames={{ section: 'glass-drawer-section' }} onKeyDown={containDialogTabFocus}>
      <div className="management-drawer-content">
        <p className="management-intro">Organize lights, keyboards, and saved lighting. These changes update local metadata and never issue a lighting command.</p>
        {error && <Alert className="management-error" type="error" showIcon title="Change failed" description={error} closable onClose={clearError} />}
        <Tabs items={items} activeKey={activeTab} onChange={key => setActiveTab(key as ManagementTab)} />
      </div>
    </Drawer>
  );
}
