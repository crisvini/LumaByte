import {
  ApiOutlined,
  AppstoreOutlined,
  BulbOutlined,
  ControlOutlined,
  HeartOutlined,
  ReloadOutlined,
  SearchOutlined,
  TeamOutlined,
  UsbOutlined,
} from '@ant-design/icons';
import { Alert, App as AntApp, Badge, Button, Card, ConfigProvider, Empty, Select, Skeleton, Tag, Typography } from 'antd';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CommandResult, CommandTarget, Device, Group, LightingCommandRequest } from '../shared/contracts.js';
import { ApiRequestError, type DiscoveryCandidate, type GroupCreateRequest, type LumabyteApi, type MixedGroupCommandAction, type PresetCreateRequest } from './api.js';
import { keyboardConnected } from './keyboard.js';
import { resolveTargetDevices } from './lighting.js';
import { DeviceGrid } from './components/DeviceGrid.js';
import { GroupGrid } from './components/GroupGrid.js';
import { LazyLoadBoundary } from './components/LazyLoadBoundary.js';
import type { ManagementTab } from './components/ManagementDialogs.js';
import { themeConfig } from './theme.js';
import { useLumabyte } from './use-lumabyte.js';

const ManagementDialogs = lazy(() => import('./components/ManagementDialogs.js').then(module => ({ default: module.ManagementDialogs })));
const DiscoveryDrawer = lazy(() => import('./components/DiscoveryDrawer.js').then(module => ({ default: module.DiscoveryDrawer })));
const ControlPanel = lazy(() => import('./components/ControlPanel.js').then(module => ({ default: module.ControlPanel })));
const MixedGroupControls = lazy(() => import('./components/MixedGroupControls.js').then(module => ({ default: module.MixedGroupControls })));
const ControlDrawer = lazy(() => import('./components/ControlDrawer.js').then(module => ({ default: module.ControlDrawer })));
const PeripheralGrid = lazy(() => import('./components/PeripheralGrid.js').then(module => ({ default: module.PeripheralGrid })));
const KeyboardControls = lazy(() => import('./components/KeyboardControls.js').then(module => ({ default: module.KeyboardControls })));

type Section = 'all' | 'devices' | 'groups' | 'favorites' | 'peripherals';

const sectionLabels: Readonly<Record<Section, string>> = {
  all: 'All Lights',
  devices: 'Devices',
  groups: 'Groups',
  favorites: 'Favorites',
  peripherals: 'Peripherals',
};

const sectionIcons = {
  all: <AppstoreOutlined aria-hidden="true" />,
  devices: <BulbOutlined aria-hidden="true" />,
  groups: <TeamOutlined aria-hidden="true" />,
  favorites: <HeartOutlined aria-hidden="true" />,
  peripherals: <UsbOutlined aria-hidden="true" />,
} satisfies Record<Section, React.ReactNode>;

const { Title, Text } = Typography;
const compactControlsQuery = '(max-width: 1199px)';

function subscribeToCompactControls(listener: () => void): () => void {
  const query = window.matchMedia?.(compactControlsQuery);
  query?.addEventListener('change', listener);
  return () => query?.removeEventListener('change', listener);
}

function compactControls(): boolean {
  return window.matchMedia?.(compactControlsQuery).matches ?? false;
}

interface InitialTargetPickerProps {
  readonly idPrefix: string;
  readonly devices: readonly Device[];
  readonly groups: readonly Group[];
  readonly selectedIds: readonly string[];
  readonly onTargetChange: (target: CommandTarget | null) => void;
}

function InitialTargetPicker({ idPrefix, devices, groups, selectedIds, onTargetChange }: InitialTargetPickerProps) {
  const targetOptions = [
    ...(devices.length > 0 ? [{
      label: 'Collective',
      options: [
        { value: 'all', label: 'All Lights' },
        ...(selectedIds.length > 0 ? [{ value: 'selection', label: `Temporary selection · ${selectedIds.length}` }] : []),
      ],
    }] : []),
    ...(devices.length > 0 ? [{
      label: 'Devices',
      options: devices.map(device => ({ value: `device:${device.id}`, label: device.name })),
    }] : []),
    ...(groups.length > 0 ? [{
      label: 'Groups',
      options: groups.map(group => ({ value: `group:${group.id}`, label: group.name })),
    }] : []),
  ];

  const selectTarget = (value: string) => {
    if (value === 'all') {
      onTargetChange({ type: 'all' });
    } else if (value === 'selection' && selectedIds.length > 0) {
      onTargetChange({ type: 'selection', deviceIds: [...new Set(selectedIds)] });
    } else if (value.startsWith('device:')) {
      const deviceId = value.slice('device:'.length);
      if (devices.some(device => device.id === deviceId)) onTargetChange({ type: 'device', deviceId });
    } else if (value.startsWith('group:')) {
      const groupId = value.slice('group:'.length);
      if (groups.some(group => group.id === groupId)) onTargetChange({ type: 'group', groupId });
    }
  };

  return (
    <Card className="control-panel control-target-prompt">
      <label className="control-field-label" htmlFor={`${idPrefix}-target-picker`}>Lighting target</label>
      <Select
        id={`${idPrefix}-target-picker`}
        aria-label="Lighting target"
        className="target-select control-target-select"
        classNames={{ popup: { root: 'control-target-popup' } }}
        placeholder="Choose a target"
        virtual={false}
        options={targetOptions}
        onChange={value => selectTarget(String(value))}
      />
      <p className="control-target-prompt-copy">Choose a target to load its current state and lighting controls. Target selection never changes lighting.</p>
    </Card>
  );
}

function pendingDeviceIds(commands: readonly CommandResult[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const command of commands) {
    for (const result of command.results) {
      if (result.status === 'requested' || result.status === 'pending') ids.add(result.deviceId);
    }
  }
  return ids;
}

function availabilitySummary(devices: readonly Device[]): string {
  const online = devices.filter(device => device.availability === 'online').length;
  const unavailable = devices.length - online;
  return unavailable > 0 ? `${online} online · ${unavailable} unavailable` : `${online} online`;
}

function sectionDevices(section: Section, devices: readonly Device[], favorites: readonly string[]): readonly Device[] {
  return section === 'favorites' ? devices.filter(device => favorites.includes(device.id)) : devices;
}

function safeLocalError(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'The local LumaByte server is unavailable.';
}

export interface AppProps {
  readonly api?: LumabyteApi;
}

export function App({ api }: AppProps) {
  const { snapshot, health, loading, error, mutate, refresh, keyboardCommands, keyboardStateStale, submittingKeyboards, submitKeyboardColor, submitKeyboardLighting, cancelKeyboardColor } = useLumabyte(api);
  const [section, setSection] = useState<Section>('all');
  const [keyboardId, setKeyboardId] = useState<string | null>(null);
  const compact = useSyncExternalStore(subscribeToCompactControls, compactControls, () => false);
  const [manualTarget, setManualTarget] = useState<CommandTarget | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [discoveryOpen, setDiscoveryOpen] = useState(false);
  const [discoveryLoaded, setDiscoveryLoaded] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);
  const [managementLoaded, setManagementLoaded] = useState(false);
  const [managementTab, setManagementTab] = useState<ManagementTab>('devices');
  const [discoveryCandidates, setDiscoveryCandidates] = useState<readonly DiscoveryCandidate[]>([]);
  const [previewTargets, setPreviewTargets] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map());
  const [favoriteMutationPending, setFavoriteMutationPending] = useState(false);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const favoriteMutationLocked = useRef(false);
  const favoriteIdsRef = useRef<readonly string[]>([]);

  const devices = snapshot?.devices ?? [];
  const keyboards = snapshot?.peripherals ?? [];
  const keyboard = keyboards.find(item => item.id === keyboardId);
  const peripheralSection = section === 'peripherals';
  const peripheralMetadataBlocked = keyboardStateStale ? 'Wait for fresh keyboard state from the local server.' : health?.storage.status === 'degraded'
    ? 'Metadata changes are unavailable while local storage is degraded.' : undefined;
  const groups = snapshot?.groups ?? [];
  const favorites = snapshot?.preferences.favoriteDeviceIds ?? [];
  const previewDeviceIds = useMemo(() => new Set([...previewTargets.values()].flat()), [previewTargets]);
  useEffect(() => {
    if (!favoriteMutationLocked.current) favoriteIdsRef.current = favorites;
  }, [favorites]);
  const filteredDevices = sectionDevices(section, devices, favorites);
  const target: CommandTarget | null = selectionMode
    ? selectedIds.length > 0 ? { type: 'selection', deviceIds: selectedIds } : null
    : manualTarget;
  const selectedDevice = target?.type === 'device' ? devices.find(device => device.id === target.deviceId) : undefined;
  const selectedGroup = target?.type === 'group' ? groups.find(group => group.id === target.groupId) : undefined;
  const isMixedGroupTarget = Boolean(selectedGroup?.members.some(member => member.type === 'keyboard'));
  const targetHasOnlineMember = selectedGroup
    ? selectedGroup.members.some(member => member.type === 'lamp'
      ? devices.some(device => device.id === member.id && device.availability === 'online')
      : keyboards.some(keyboard => keyboard.id === member.id && keyboard.availability === 'online'))
    : resolveTargetDevices(target, devices, groups).some(device => device.availability === 'online');
  const pending = useMemo(() => pendingDeviceIds(snapshot?.commands ?? []), [snapshot?.commands]);
  const serverLabel = health?.storage.status === 'degraded'
    ? 'Storage degraded'
    : error
      ? 'Server disconnected'
      : health?.status === 'ok'
        ? 'Server online'
        : 'Connecting';

  const openDeviceControls = (deviceId: string) => {
    setSelectionMode(false);
    setSelectedIds([]);
    setManualTarget({ type: 'device', deviceId });
    if (window.matchMedia?.('(max-width: 1199px)').matches) setControlsOpen(true);
  };

  const openGroupControls = (groupId: string) => {
    setSelectionMode(false);
    setSelectedIds([]);
    setManualTarget({ type: 'group', groupId });
    if (window.matchMedia?.('(max-width: 1199px)').matches) setControlsOpen(true);
  };

  const toggleSelection = (deviceId: string) => {
    setSelectionMode(true);
    setSelectedIds(current => current.includes(deviceId) ? current.filter(id => id !== deviceId) : [...current, deviceId]);
  };

  const onTargetChange = (nextTarget: CommandTarget | null) => {
    if (nextTarget?.type === 'selection') {
      setManualTarget(null);
      setSelectedIds([...new Set(nextTarget.deviceIds)]);
      setSelectionMode(true);
    } else {
      setSelectedIds([]);
      setSelectionMode(false);
      setManualTarget(nextTarget);
    }
  };

  const sendCommand = useCallback((commandTarget: CommandTarget, action: LightingCommandRequest) =>
    mutate(client => client.sendCommand({ target: commandTarget, action })), [mutate]);
  const sendMixedGroupCommand = useCallback((commandTarget: Extract<CommandTarget, { readonly type: 'group' }>, action: MixedGroupCommandAction) =>
    mutate(client => client.sendMixedGroupCommand({ target: commandTarget, action })), [mutate]);

  const updatePreview = useCallback((previewTarget: CommandTarget, active: boolean) => {
    const ids = resolveTargetDevices(previewTarget, devices, groups)
      .filter(device => device.availability === 'online')
      .map(device => device.id);
    setPreviewTargets(current => {
      const key = JSON.stringify(previewTarget);
      if (!active && !current.has(key)) return current;
      const next = new Map(current);
      if (active) next.set(key, ids);
      else next.delete(key);
      return next;
    });
  }, [devices, groups]);

  const scanForDevices = async () => {
    setDiscoveryLoading(true);
    setDiscoveryError(null);
    try {
      const candidates = await mutate(client => client.discover());
      setDiscoveryCandidates(candidates);
      return candidates;
    } catch (scanError) {
      setDiscoveryCandidates([]);
      setDiscoveryError(safeLocalError(scanError));
      throw scanError;
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const registerCandidate = async (request: { readonly candidateId: string; readonly name: string }) => {
    await mutate(client => client.createDevice(request));
  };

  const toggleDeviceFavorite = async (deviceId: string) => {
    if (favoriteMutationLocked.current) return;
    favoriteMutationLocked.current = true;
    setFavoriteMutationPending(true);
    const current = favoriteIdsRef.current;
    const next = current.includes(deviceId)
      ? current.filter(id => id !== deviceId)
      : [...current, deviceId];
    favoriteIdsRef.current = next;
    try {
      const updated = await mutate(client => client.updatePreferences(next));
      favoriteIdsRef.current = updated.favoriteDeviceIds;
    } catch (favoriteRequestError) {
      favoriteIdsRef.current = current;
      await refresh();
      throw favoriteRequestError;
    } finally {
      favoriteMutationLocked.current = false;
      setFavoriteMutationPending(false);
    }
  };

  const toggleFavoriteFromCard = async (deviceId: string) => {
    setFavoriteError(null);
    try {
      await toggleDeviceFavorite(deviceId);
    } catch (favoriteRequestError) {
      setFavoriteError(safeLocalError(favoriteRequestError));
    }
  };

  const saveGroup = async (groupId: string | undefined, body: GroupCreateRequest) => {
    await mutate(client => groupId ? client.updateGroup(groupId, body) : client.createGroup(body));
  };

  const savePreset = async (presetId: string | undefined, body: PresetCreateRequest) => {
    await mutate(client => presetId ? client.updatePreset(presetId, body) : client.createPreset(body));
  };

  const openManagement = (tab: ManagementTab) => {
    setManagementTab(tab);
    setManagementLoaded(true);
    setManagementOpen(true);
  };

  const openDiscovery = () => {
    setDiscoveryLoaded(true);
    setDiscoveryOpen(true);
  };

  const controlPanelProps = {
    target,
    devices,
    groups,
    presets: snapshot?.presets ?? [],
    commands: snapshot?.commands ?? [],
    selectedIds,
    onTargetChange,
    onCommand: sendCommand,
    onPreviewChange: updatePreview,
  };
  const renderControlContent = (idPrefix: string) => target === null
    ? <InitialTargetPicker idPrefix={idPrefix} devices={devices} groups={groups} selectedIds={selectedIds} onTargetChange={onTargetChange} />
    : isMixedGroupTarget && selectedGroup ? (
      <LazyLoadBoundary>
        <Suspense fallback={<Card className="control-panel control-panel-loading"><span role="status">Loading mixed group controls…</span></Card>}>
          <MixedGroupControls
            key={`${snapshot?.bootId}:${selectedGroup.id}`}
            group={selectedGroup}
            devices={devices}
            keyboards={keyboards}
            presets={snapshot?.rgbPresets ?? []}
            operations={snapshot?.peripheralCommands ?? []}
            sustainedRgb={snapshot?.peripheralSubsystem.sustainedRgb ?? false}
            stale={keyboardStateStale}
            onCommand={sendMixedGroupCommand}
          />
        </Suspense>
      </LazyLoadBoundary>
    )
    : (
      <LazyLoadBoundary>
        <Suspense fallback={<Card className="control-panel control-panel-loading"><span role="status">Loading lighting controls…</span></Card>}>
          <ControlPanel {...controlPanelProps} idPrefix={idPrefix} />
        </Suspense>
      </LazyLoadBoundary>
    );
  const keyboardControlContent = keyboard ? (
    <LazyLoadBoundary>
      <Suspense fallback={<Card className="control-panel"><Skeleton active paragraph={{ rows: 3 }} /></Card>}>
        <KeyboardControls
          key={`${snapshot?.bootId}:${keyboard.id}`}
          keyboard={keyboard}
          activity={keyboardCommands.get(keyboard.id)}
          activeSession={snapshot?.activeKeyboardLightingSessions.find(item => item.keyboardId === keyboard.id)}
          lightingSelection={snapshot?.keyboardLighting.find(item => item.keyboardId === keyboard.id)}
          sending={submittingKeyboards.has(keyboard.id)}
          stale={keyboardStateStale}
          metadataBlocked={peripheralMetadataBlocked}
          presets={snapshot?.rgbPresets ?? []}
          lightingPresets={snapshot?.keyboardLightingPresets ?? []}
            writesEnabled={snapshot?.peripheralSubsystem.writesEnabled ?? false}
            boundedContinuousRgb={snapshot?.peripheralSubsystem.boundedContinuousRgb ?? false}
            sustainedRgb={snapshot?.peripheralSubsystem.sustainedRgb ?? false}
          onApply={submitKeyboardColor}
          onApplyLighting={submitKeyboardLighting}
          onCancel={cancelKeyboardColor}
          onSavePreset={(name, color) => mutate(client => client.createRgbPreset({ name, color }))}
          onRenamePreset={(id, name) => mutate(client => client.updateRgbPreset(id, { name }))}
          onDeletePreset={id => mutate(client => client.deleteRgbPreset(id))}
          onSaveLightingPreset={(name, category, configuration) => mutate(client => client.createKeyboardLightingPreset({ name, category, configuration }))}
          onRenameLightingPreset={(id, name) => mutate(client => client.updateKeyboardLightingPreset(id, { name }))}
          onDeleteLightingPreset={id => mutate(client => client.deleteKeyboardLightingPreset(id))}
        />
      </Suspense>
    </LazyLoadBoundary>
  ) : <Card className="control-panel control-target-prompt"><p className="control-target-prompt-copy">Open a keyboard’s controls to preview a color.</p></Card>;
  const sectionTitle = sectionLabels[section];

  return (
    <ConfigProvider theme={themeConfig}>
      <AntApp>
        <div className="app-shell">
          <aside className="app-sidebar" aria-label="LumaByte navigation panel">
            <img className="brand-logo" src="/assets/logo.png?v=fa80fa62" alt="LumaByte" width="132" height="132" />
            <p className="brand-slogan">Your lights. Your rules.</p>

            <nav className="primary-navigation" aria-label="Primary navigation">
              {(Object.keys(sectionLabels) as Section[]).map(item => (
                <Button
                  key={item}
                  type={section === item ? 'primary' : 'text'}
                  className={`navigation-button${section === item ? ' is-active' : ''}`}
                  icon={sectionIcons[item]}
                  aria-current={section === item ? 'page' : undefined}
                  onClick={() => {
                    if (item !== section) setControlsOpen(false);
                    setSection(item);
                  }}
                >
                  {sectionLabels[item]}
                  {item === 'favorites' && favorites.length > 0 && <span className="navigation-count">{favorites.length}</span>}
                </Button>
              ))}
            </nav>

            <div className="sidebar-server-status" role="status" aria-live="polite">
              <Badge status={serverLabel === 'Server online' ? 'success' : serverLabel === 'Connecting' ? 'processing' : 'error'} />
              <span>{serverLabel}</span>
            </div>
            <div className="sidebar-caption">LOCAL CONTROL · PRIVATE BY DESIGN</div>
          </aside>

          <main className="app-main">
            <header className="main-header">
              <div>
                <span className="section-eyebrow">LUMABYTE / LOCAL LIGHTING</span>
                <Title level={1}>{sectionTitle}</Title>
              </div>
              <div className="main-header-actions">
                <Button icon={<ControlOutlined aria-hidden="true" />} className="mobile-controls-button" disabled={peripheralSection && !keyboard} onClick={() => setControlsOpen(true)}>
                  Controls
                </Button>
                {peripheralSection ? (
                  <Button icon={<ReloadOutlined aria-hidden="true" />} onClick={() => void refresh()}>Refresh keyboards</Button>
                ) : (
                  <>
                    <Button className="manage-button" onClick={() => openManagement('devices')}>Manage</Button>
                    <Button type="primary" icon={<SearchOutlined aria-hidden="true" />} onClick={openDiscovery} aria-label="Discover devices">
                      Discover devices
                    </Button>
                  </>
                )}
              </div>
            </header>

            {error && <Alert className="server-alert" type="error" showIcon title="LumaByte is disconnected" description={error} />}
            {peripheralSection && keyboardStateStale && !error && (
              <Alert className="server-alert" type="warning" showIcon title="Keyboard state is out of date" description="Keyboard actions will be available after the next current snapshot." />
            )}
            {health?.storage.status === 'degraded' && (
              <Alert className="server-alert" type="error" showIcon title="Local storage is degraded" description="Metadata changes are unavailable until local storage recovers." />
            )}
            {health?.storage.status === 'recovered' && (
              <Alert className="server-alert" type="warning" showIcon title="Local state was recovered" description="The latest valid local backup is in use." />
            )}
            {favoriteError && <Alert className="server-alert" type="error" showIcon title="Favorite update failed" description={favoriteError} />}

            {peripheralSection ? (
              <LazyLoadBoundary>
                <Suspense fallback={<div className="device-loading" role="status" aria-label="Loading keyboards"><Skeleton active /></div>}>
                  <PeripheralGrid
                    loading={loading}
                    ready={snapshot !== null}
                    status={snapshot?.peripheralSubsystem ?? { state: 'initializing', writesEnabled: false, boundedContinuousRgb: false, message: 'Waiting for the local LumaByte server.' }}
                    blocked={peripheralMetadataBlocked}
                    keyboards={keyboards}
                    candidates={snapshot?.peripheralCandidates ?? []}
                    activity={keyboardCommands}
                    selectedId={keyboardId}
                    onOpenControls={id => { setKeyboardId(id); if (compact) setControlsOpen(true); }}
                    onRegister={data => mutate(client => client.createPeripheral(data))}
                    onRename={(id, name) => mutate(client => client.renamePeripheral(id, name))}
                    onRemove={async id => {
                      await mutate(client => client.deletePeripheral(id));
                      setKeyboardId(current => current === id ? null : current);
                    }}
                  />
                </Suspense>
              </LazyLoadBoundary>
            ) : <>
            <section className="lighting-overview" aria-label="Device summary">
              <div className="overview-label"><ApiOutlined /> Registered lights</div>
              <div className="overview-stat">{snapshot ? devices.length : '—'}</div>
              <div className="overview-copy">{snapshot ? availabilitySummary(devices) : 'Waiting for local server'}</div>
              <div className="overview-divider" aria-hidden="true" />
              <div className="overview-secondary">
                <span><strong>{groups.length}</strong> groups</span>
                <span><strong>{favorites.length}</strong> favorites</span>
              </div>
            </section>

            <section className="device-stage" aria-labelledby="stage-title">
              <div className="stage-heading">
                <div>
                  <Text className="section-eyebrow">YOUR SPACE</Text>
                  <Title level={2} id="stage-title">{section === 'groups' ? 'Light groups' : section === 'favorites' ? 'Favorite lights' : 'Your lights'}</Title>
                </div>
                <div className="stage-actions">
                  {snapshot && <Text className="secondary-copy">{section === 'groups' ? `${groups.length} groups` : `${filteredDevices.length} of ${devices.length} lights`}</Text>}
                  {section !== 'groups' && devices.length > 1 && (
                    <Button
                      aria-pressed={selectionMode}
                      type={selectionMode ? 'primary' : 'default'}
                      onClick={() => {
                        if (selectionMode) {
                          setSelectionMode(false);
                          setSelectedIds([]);
                        } else {
                          setManualTarget(null);
                          setSelectionMode(true);
                          if (window.matchMedia?.('(max-width: 1199px)').matches) setControlsOpen(true);
                        }
                      }}
                    >
                      {selectionMode ? `Selecting ${selectedIds.length}` : 'Select lights'}
                    </Button>
                  )}
                </div>
              </div>

              {loading && !snapshot ? (
                <div className="device-loading" aria-label="Loading lights"><Skeleton active paragraph={{ rows: 4 }} /><Skeleton active paragraph={{ rows: 4 }} /></div>
              ) : !snapshot ? (
                <Card className="empty-card"><Empty description="Waiting for the local LumaByte server" /></Card>
              ) : section === 'groups' ? (
                groups.length > 0 ? <GroupGrid groups={groups} devices={devices} keyboards={keyboards} onOpenControls={openGroupControls} /> : (
                  <Card className="empty-card">
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No groups yet" />
                    <Button type="primary" onClick={() => openManagement('groups')}>Create a group</Button>
                  </Card>
                )
              ) : filteredDevices.length > 0 ? (
                <DeviceGrid
                  devices={filteredDevices}
                  favoriteIds={favorites}
                  favoriteMutationPending={favoriteMutationPending}
                  pendingDeviceIds={pending}
                  previewDeviceIds={previewDeviceIds}
                  selectedDeviceId={selectedDevice?.id}
                  selectedIds={selectedIds}
                  selectionMode={selectionMode}
                  onOpenControls={openDeviceControls}
                  onToggleFavorite={deviceId => void toggleFavoriteFromCard(deviceId)}
                  onToggleSelection={toggleSelection}
                />
              ) : section === 'favorites' ? (
                <Card className="empty-card"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No favorite lights yet" /></Card>
              ) : devices.length === 0 ? (
                <Card className="empty-card no-devices-card">
                  <div className="empty-bulb" aria-hidden="true"><BulbOutlined /></div>
                  <Title level={3}>No lights are registered yet</Title>
                  <Text className="secondary-copy">Discover devices on your local network to begin.</Text>
                  <Button type="primary" icon={<SearchOutlined aria-hidden="true" />} onClick={openDiscovery} aria-label="Discover devices">
                    Discover devices
                  </Button>
                </Card>
              ) : (
                <Card className="empty-card"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No devices match this view" /></Card>
              )}
            </section>
            </>}

            <footer className="app-footer">Local network · Windows · HTTP stays on this PC</footer>
          </main>

          <aside className="control-column" aria-label={peripheralSection ? 'Keyboard controls' : 'Lighting controls'}>
            <div className="control-scroll control-column-scroll">
              <div className="control-column-heading">
                <span className="section-eyebrow">CONTEXTUAL CONTROL</span>
                {peripheralSection ? (
                  <Tag variant="filled"><UsbOutlined aria-hidden="true" /> {!keyboard ? 'Awaiting keyboard' : !keyboardStateStale && keyboardConnected(keyboard) ? 'Keyboard ready' : 'Keyboard unavailable'}</Tag>
                ) : <Tag variant="filled"><BulbOutlined aria-hidden="true" /> {target === null ? 'Awaiting target' : targetHasOnlineMember ? 'Target ready' : 'No online lights'}</Tag>}
              </div>
              {peripheralSection ? !compact && keyboardControlContent : renderControlContent('desktop-control')}
            </div>
          </aside>

          {(peripheralSection ? compact : controlsOpen) && (
            <LazyLoadBoundary>
              <Suspense fallback={null}>
                <ControlDrawer open={controlsOpen} title={peripheralSection ? 'Keyboard controls' : isMixedGroupTarget ? 'Mixed group controls' : undefined} onClose={() => setControlsOpen(false)}>
                  {peripheralSection ? keyboardControlContent : renderControlContent('drawer-control')}
                </ControlDrawer>
              </Suspense>
            </LazyLoadBoundary>
          )}
          {discoveryLoaded && <LazyLoadBoundary><Suspense fallback={<span role="status">Loading discovery…</span>}><DiscoveryDrawer
            open={discoveryOpen}
            onClose={() => setDiscoveryOpen(false)}
            candidates={discoveryCandidates}
            loading={discoveryLoading}
            error={discoveryError}
            onDiscover={scanForDevices}
            onRegister={registerCandidate}
          /></Suspense></LazyLoadBoundary>}
          {managementLoaded && <LazyLoadBoundary><Suspense fallback={<span role="status">Loading management…</span>}><ManagementDialogs
            open={managementOpen}
            onClose={() => setManagementOpen(false)}
            initialTab={managementTab}
            devices={devices}
            keyboards={keyboards}
            groups={groups}
            presets={snapshot?.presets ?? []}
            favoriteDeviceIds={favorites}
            onRenameDevice={async (deviceId, name) => { await mutate(client => client.renameDevice(deviceId, name)); }}
            onDeleteDevice={async deviceId => {
              await mutate(client => client.deleteDevice(deviceId));
              if (manualTarget?.type === 'device' && manualTarget.deviceId === deviceId) setManualTarget(null);
              if (selectedIds.includes(deviceId)) {
                const remaining = selectedIds.filter(id => id !== deviceId);
                setSelectedIds(remaining);
                if (remaining.length === 0) setSelectionMode(false);
              }
            }}
            onSaveGroup={saveGroup}
            onDeleteGroup={async groupId => {
              await mutate(client => client.deleteGroup(groupId));
              if (manualTarget?.type === 'group' && manualTarget.groupId === groupId) setManualTarget(null);
            }}
            onSavePreset={savePreset}
            onDeletePreset={async presetId => { await mutate(client => client.deletePreset(presetId)); }}
            onToggleFavorite={toggleDeviceFavorite}
          /></Suspense></LazyLoadBoundary>}
        </div>
      </AntApp>
    </ConfigProvider>
  );
}
