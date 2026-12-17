import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Lỗi giao diện Motion Agent:', error, info); }

  resetDefaults = () => {
    let desktopQuery = '';
    try {
      desktopQuery = new URLSearchParams(window.location.search).get('desktop') === '1' ? '/?desktop=1' : '/';
      localStorage.clear();
      sessionStorage.clear();
    } catch {}
    window.location.href = desktopQuery || '/';
  };

  render() {
    if (!this.state.error) return this.props.children;
    const err = this.state.error;
    return (
      <main className="fatal-error" role="alert" style={{
        minHeight: '100vh', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', background: '#0b0c10',
        color: '#f0f3fa', fontFamily: 'system-ui, -apple-system, sans-serif', padding: '24px'
      }}>
        <div style={{
          maxWidth: '560px', width: '100%', background: '#13141a',
          border: '1px solid #232634', borderRadius: '14px', padding: '28px',
          boxShadow: '0 16px 40px rgba(0,0,0,0.6)'
        }}>
          <h1 style={{ fontSize: '20px', fontWeight: 600, color: '#ff5c5c', margin: '0 0 10px 0' }}>
            Giao diện gặp sự cố
          </h1>
          <p style={{ fontSize: '13.5px', color: '#9aa1b2', margin: '0 0 20px 0', lineHeight: 1.5 }}>
            Không thể hiển thị phần này do lỗi JavaScript trong trình duyệt. Video và project đã lưu trên máy vẫn an toàn.
          </p>

          {err ? (
            <details style={{
              background: '#0d0e12', border: '1px solid #1f212a', borderRadius: '8px',
              padding: '10px 12px', marginBottom: '22px', fontSize: '12px'
            }}>
              <summary style={{ cursor: 'pointer', color: '#d4ff00', fontWeight: 500 }}>
                Chi tiết lỗi: {String(err.message || err)}
              </summary>
              <pre style={{
                marginTop: '10px', color: '#e06c75', whiteSpace: 'pre-wrap',
                wordBreak: 'break-word', maxHeight: '180px', overflowY: 'auto',
                fontSize: '11px', lineHeight: 1.45
              }}>
                {err.stack || String(err)}
              </pre>
            </details>
          ) : null}

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="pink-btn"
              onClick={() => window.location.reload()}
              style={{
                padding: '9px 18px', borderRadius: '8px', border: 0,
                background: '#d4ff00', color: '#0a0b0e', fontWeight: 600,
                fontSize: '13px', cursor: 'pointer'
              }}
            >
              Tải lại giao diện
            </button>
            <button
              type="button"
              onClick={this.resetDefaults}
              style={{
                padding: '9px 18px', borderRadius: '8px', border: '1px solid #2d303f',
                background: '#1a1c24', color: '#c5cad6', fontWeight: 500,
                fontSize: '13px', cursor: 'pointer'
              }}
            >
              Khôi phục mặc định & Xóa cache
            </button>
          </div>
        </div>
      </main>
    );
  }
}

export class SectionErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error(`Lỗi component [${this.props.name || 'section'}]:`, error); }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="section-error-fallback" style={{
        padding: '16px', margin: '12px', background: '#15161d',
        border: '1px solid #313545', borderRadius: '8px', color: '#c5cad6'
      }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: '#ff6b6b', marginBottom: '6px' }}>
          Lỗi tải {this.props.name || 'khung này'}
        </div>
        <div style={{ fontSize: '11.5px', color: '#888f9f', marginBottom: '10px' }}>
          {String(this.state.error?.message || this.state.error)}
        </div>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          style={{
            padding: '5px 12px', borderRadius: '6px', border: '1px solid #3c4052',
            background: '#1f222d', color: '#fff', fontSize: '12px', cursor: 'pointer'
          }}
        >
          Thử nạp lại
        </button>
      </div>
    );
  }
}
