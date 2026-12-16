import {
  ApiOutlined,
  AppstoreOutlined,
  BulbOutlined,
  ControlOutlined,
  HeartOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Alert, App as AntApp, Badge, Button, Card, ConfigProvider, Drawer, Empty, Skeleton, Tag, Typography } from 'antd';
import { useMemo, useState } from 'react';
import type { CommandResult, Device, Group } from '../shared/contracts.js';
import type { LumabyteApi } from './api.js';
import { DeviceGrid } from './components/DeviceGrid.js';
import { GroupGrid } from './components/GroupGrid.js';
import { themeConfig } from './theme.js';
import { useLumabyte } from './use-lumabyte.js';

type Section = 'all' | 'devices' | 'groups' | 'favorites';

const sectionLabels: Readonly<Record<Section, string>> = {
  all: 'All Lights',
  devices: 'Devices',
  groups: 'Groups',
  favorites: 'Favorites',
};

const sectionIcons = {
  all: <AppstoreOutlined aria-hidden="true" />,
  devices: <BulbOutlined aria-hidden="true" />,
  groups: <TeamOutlined aria-hidden="true" />,
  favorites: <HeartOutlined aria-hidden="true" />,
} satisfies Record<Section, React.ReactNode>;

const { Title, Text } = Typography;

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

function ControlPlaceholder({ device, group }: { readonly device?: Device; readonly group?: Group }) {
  const target = device?.name ?? group?.name;
  return (
    <Card className="control-placeholder">
      <div className="control-placeholder-topline">
        <span className="control-panel-icon"><ControlOutlined /></span>
        <Tag>{target ? 'Target selected' : 'No target selected'}</Tag>
      </div>
      <Title level={3}>{target ?? 'Choose a light'}</Title>
      <Text className="secondary-copy">
        {target ? 'Your lighting controls will follow this target.' : 'Choose a device or group to see its lighting controls.'}
      </Text>
      {!target && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Select a light or group" />}
      {target && <div className="control-placeholder-state">Selection does not change the current lighting state.</div>}
    </Card>
  );
}

export interface AppProps {
  readonly api?: LumabyteApi;
}

export function App({ api }: AppProps) {
  const { snapshot, health, loading, error } = useLumabyte(api);
  const [section, setSection] = useState<Section>('all');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [discoveryOpen, setDiscoveryOpen] = useState(false);

  const devices = snapshot?.devices ?? [];
  const groups = snapshot?.groups ?? [];
  const favorites = snapshot?.preferences.favoriteDeviceIds ?? [];
  const filteredDevices = sectionDevices(section, devices, favorites);
  const selectedDevice = devices.find(device => device.id === selectedDeviceId);
  const selectedGroup = groups.find(group => group.id === selectedGroupId);
  const pending = useMemo(() => pendingDeviceIds(snapshot?.commands ?? []), [snapshot?.commands]);
  const serverLabel = health?.storage.status === 'degraded'
    ? 'Storage degraded'
    : error
      ? 'Server disconnected'
      : health?.status === 'ok'
        ? 'Server online'
        : 'Connecting';

  const openDeviceControls = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    setSelectedGroupId(null);
    if (window.matchMedia?.('(max-width: 1199px)').matches) setControlsOpen(true);
  };

  const openGroupControls = (groupId: string) => {
    setSelectedGroupId(groupId);
    setSelectedDeviceId(null);
    if (window.matchMedia?.('(max-width: 1199px)').matches) setControlsOpen(true);
  };

  const panel = <ControlPlaceholder device={selectedDevice} group={selectedGroup} />;
  const sectionTitle = sectionLabels[section];

  return (
    <ConfigProvider theme={themeConfig}>
      <AntApp>
        <div className="app-shell">
          <aside className="app-sidebar" aria-label="LumaByte navigation panel">
            <div className="brand-lockup">
              <span className="brand-mark" aria-hidden="true"><BulbOutlined /></span>
              <span className="brand-name">LumaByte</span>
            </div>
            <p className="brand-slogan">Your lights. Your rules.</p>

            <nav className="primary-navigation" aria-label="Primary navigation">
              {(Object.keys(sectionLabels) as Section[]).map(item => (
                <Button
                  key={item}
                  type={section === item ? 'primary' : 'text'}
                  className={`navigation-button${section === item ? ' is-active' : ''}`}
                  icon={sectionIcons[item]}
                  aria-current={section === item ? 'page' : undefined}
                  onClick={() => setSection(item)}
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
                <Button icon={<ControlOutlined aria-hidden="true" />} className="mobile-controls-button" onClick={() => setControlsOpen(true)}>
                  Controls
                </Button>
                <Button type="primary" icon={<SearchOutlined aria-hidden="true" />} onClick={() => setDiscoveryOpen(true)} aria-label="Discover devices">
                  Discover devices
                </Button>
              </div>
            </header>

            {error && <Alert className="server-alert" type="error" showIcon message="LumaByte is disconnected" description={error} />}
            {health?.storage.status === 'degraded' && (
              <Alert className="server-alert" type="error" showIcon message="Local storage is degraded" description="Metadata changes are unavailable until local storage recovers." />
            )}
            {health?.storage.status === 'recovered' && (
              <Alert className="server-alert" type="warning" showIcon message="Local state was recovered" description="The latest valid local backup is in use." />
            )}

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
                {snapshot && <Text className="secondary-copy">{section === 'groups' ? `${groups.length} groups` : `${filteredDevices.length} of ${devices.length} lights`}</Text>}
              </div>

              {loading && !snapshot ? (
                <div className="device-loading" aria-label="Loading lights"><Skeleton active paragraph={{ rows: 4 }} /><Skeleton active paragraph={{ rows: 4 }} /></div>
              ) : !snapshot ? (
                <Card className="empty-card"><Empty description="Waiting for the local LumaByte server" /></Card>
              ) : section === 'groups' ? (
                groups.length > 0 ? <GroupGrid groups={groups} onOpenControls={openGroupControls} /> : (
                  <Card className="empty-card">
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No groups yet" />
                    <Button type="primary" onClick={() => setSection('groups')}>Create a group</Button>
                  </Card>
                )
              ) : filteredDevices.length > 0 ? (
                <DeviceGrid
                  devices={filteredDevices}
                  favoriteIds={favorites}
                  pendingDeviceIds={pending}
                  selectedDeviceId={selectedDeviceId}
                  onOpenControls={openDeviceControls}
                  onToggleFavorite={() => undefined}
                />
              ) : section === 'favorites' ? (
                <Card className="empty-card"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No favorite lights yet" /></Card>
              ) : devices.length === 0 ? (
                <Card className="empty-card no-devices-card">
                  <div className="empty-bulb" aria-hidden="true"><BulbOutlined /></div>
                  <Title level={3}>No lights are registered yet</Title>
                  <Text className="secondary-copy">Discover devices on your local network to begin.</Text>
                  <Button type="primary" icon={<SearchOutlined aria-hidden="true" />} onClick={() => setDiscoveryOpen(true)} aria-label="Discover devices">
                    Discover devices
                  </Button>
                </Card>
              ) : (
                <Card className="empty-card"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No devices match this view" /></Card>
              )}
            </section>

            <footer className="app-footer">Local network · Windows · HTTP stays on this PC</footer>
          </main>

          <aside className="control-column" aria-label="Lighting controls">
            <div className="control-column-heading">
              <span className="section-eyebrow">CONTEXTUAL CONTROL</span>
              <Tag variant="filled"><BulbOutlined aria-hidden="true" /> {selectedDevice || selectedGroup ? 'Target ready' : 'Awaiting target'}</Tag>
            </div>
            {panel}
          </aside>

          <Drawer title="Lighting controls" open={controlsOpen} onClose={() => setControlsOpen(false)} placement="right" size={380}>
            {panel}
          </Drawer>
          <Drawer title="Device discovery" open={discoveryOpen} onClose={() => setDiscoveryOpen(false)} placement="right" size={420}>
            <div className="discovery-placeholder">
              <SearchOutlined />
              <Title level={3}>Discover local lights</Title>
              <Text className="secondary-copy">Device discovery runs only when you start a scan.</Text>
              <Button type="primary" icon={<SearchOutlined aria-hidden="true" />}>Scan local network</Button>
            </div>
          </Drawer>
        </div>
      </AntApp>
    </ConfigProvider>
  );
}
