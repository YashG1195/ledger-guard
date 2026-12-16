import { Line } from 'react-chartjs-2';
import { CategoryScale, Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

export function UsageChart({ usage }) {
  const dataset = usage?.datasets?.[0];
  return <Line data={{ labels: usage?.labels || [], datasets: [{ label: dataset?.label || 'Usage', data: dataset?.data || [], borderColor: '#3478f6', backgroundColor: 'rgba(52,120,246,.09)', tension: .35, fill: true, pointRadius: 2 }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => `$${Number(context.parsed.y).toFixed(2)}` } } }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7, color: '#778198' } }, y: { grid: { color: '#eef0f5' }, ticks: { color: '#778198', callback: (value) => `$${Number(value).toFixed(2)}` } } } }} />;
}
