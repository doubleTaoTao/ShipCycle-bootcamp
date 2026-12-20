import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Shell } from '../shell';
import { Badge, ErrorView, Loading } from '../ui';

export function RoadmapPage() {
  const q = useQuery({ queryKey: ['roadmap'], queryFn: api.roadmap });
  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorView error={q.error} />;
  else {
    const { current_version, versions } = q.data!;
    body = (
      <div className="page">
        <div className="page-head"><div>
          <h1>功能地图</h1>
          <p>版本沿一条主路径演进：需求 → 规格 → 受控代码变更</p>
        </div></div>
        <div className="lanes">
          {versions.map(w => {
            const now = w.version === current_version;
            return (
              <div key={w.version} className={`panel wk${now ? ' now' : ''}`}>
                <div className="n">{w.version}</div>
                <h2>{w.title}</h2>
                <p>{w.modules.join('、')}</p>
                {now ? <Badge tone="accent" glyph="lamp">当前版本</Badge>
                  : <Badge tone="success">已完成</Badge>}
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  return <Shell crumbs={['功能地图']}>{body}</Shell>;
}
