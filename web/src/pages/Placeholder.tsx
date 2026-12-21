export default function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <section>
      <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.6rem' }}>{title}</h2>
      <p style={{ color: 'var(--muted)', margin: 0 }}>{note}</p>
      <p style={{ color: 'var(--muted)', opacity: 0.6, marginTop: '2rem' }}>建置中</p>
    </section>
  )
}
