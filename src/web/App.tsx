import { BulbOutlined, CheckCircleFilled } from '@ant-design/icons';
import { App as AntApp, Card, ConfigProvider, Tag, Typography } from 'antd';
import { themeConfig } from './theme.js';

const { Paragraph, Title } = Typography;

export function App() {
  return (
    <ConfigProvider theme={themeConfig}>
      <AntApp>
        <main className="app-shell">
          <header className="app-header">
            <span className="app-eyebrow">LOCAL LIGHTING</span>
            <img className="app-logo" src="/assets/logo.png" alt="LumaByte" width="180" height="180" />
            <Paragraph className="app-description">
              A quiet foundation for local control of your lights.
            </Paragraph>
          </header>

          <Card className="foundation-card" variant="outlined">
            <div className="foundation-status">
              <span className="foundation-icon" aria-hidden="true">
                <BulbOutlined />
              </span>
              <div className="foundation-copy">
                <div className="foundation-heading">
                  <Title level={3}>Foundation ready</Title>
                  <Tag color="success">Phase 2</Tag>
                </div>
                <Paragraph>Frontend and loopback server scaffolding are available.</Paragraph>
              </div>
              <CheckCircleFilled className="foundation-check" aria-label="Ready" />
            </div>
          </Card>

          <footer className="app-footer">Local network · Windows</footer>
        </main>
      </AntApp>
    </ConfigProvider>
  );
}
