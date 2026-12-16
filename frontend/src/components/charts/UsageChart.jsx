import { Line } from 'react-chartjs-2';
import { CategoryScale, Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
import { useMemo } from 'react';
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

const limitLinePlugin = {
  id: 'usageLimitLine',
  afterDatasetsDraw(chart, _args, options) {
    if (!Number.isFinite(options.value)) return;
    const y = chart.scales.y.getPixelForValue(options.value);
    const { left, right, top, bottom } = chart.chartArea;
    if (y < top || y > bottom) return;
    const context = chart.ctx;
    context.save();
    context.strokeStyle = options.color;
    context.setLineDash([6, 4]);
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
    context.restore();
  },
};

export function UsageChart({ usage, limit, limitColor = '#94a3b8' }) {
  const dataset = usage?.datasets?.[0];
  const values = dataset?.data || [];
  const maxValue = Math.max(0, ...values.map(Number), Number(limit) || 0);
  const data = useMemo(() => ({
    labels: usage?.labels || [],
    datasets: [{ label: dataset?.label || 'Usage', data: values, borderColor: '#3478f6', backgroundColor: 'rgba(52,120,246,.09)', tension: .35, fill: true, pointRadius: 2 }],
  }), [dataset?.label, usage?.labels, values]);
  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 180 },
    plugins: {
      legend: { display: false },
      usageLimitLine: { value: limit != null && Number.isFinite(Number(limit)) ? Number(limit) : undefined, color: limitColor },
      tooltip: { callbacks: { label: (context) => `$${Number(context.parsed.y).toFixed(2)}` } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { maxTicksLimit: 7, color: '#778198' } },
      y: { max: maxValue > 0 ? maxValue * 1.08 : undefined, grid: { color: '#eef0f5' }, ticks: { color: '#778198', callback: (value) => `$${Number(value).toFixed(2)}` } },
    },
  }), [limit, limitColor, maxValue]);
  return <Line data={data} options={options} plugins={[limitLinePlugin]} />;
}
