import { useMemo } from 'react';
import { ArcElement, Chart as ChartJS, Tooltip } from 'chart.js';
import { Doughnut } from 'react-chartjs-2';

ChartJS.register(ArcElement, Tooltip);

export function LimitDoughnut({ percent, color }) {
  const used = Math.max(0, Number(percent) || 0);
  const remainder = Math.max(100 - used, 0);
  const data = useMemo(() => ({
    labels: ['Used', 'Remaining'],
    datasets: [{ data: [used, remainder], backgroundColor: [color, '#e8ecf3'], borderWidth: 0, hoverOffset: 0 }],
  }), [color, remainder, used]);
  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    cutout: '76%',
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (context) => `${context.label}: ${Number(context.raw).toFixed(1)}%` } },
    },
  }), []);

  return <div className="relative size-36" aria-label={`Spending limit ${used}% used`}><Doughnut data={data} options={options} /><span className="pointer-events-none absolute inset-0 grid place-items-center text-center text-sm font-bold">{used}%<span className="sr-only"> used</span></span></div>;
}
