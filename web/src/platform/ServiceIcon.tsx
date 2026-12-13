export function ServiceMark({ icon, name }: { icon: string; name: string }) {
  return <span className="service-mark" style={{ maskImage: `url(/service-icons/${icon}.svg)` }} role="img" aria-label={name} />;
}

export function ServiceIcon({ icon, name }: { icon?: string; name: string }) {
  if (!icon) return <span className="plugin-icon">{name.slice(0, 1).toUpperCase()}</span>;
  return <span className="plugin-icon"><ServiceMark icon={icon} name={name} /></span>;
}
