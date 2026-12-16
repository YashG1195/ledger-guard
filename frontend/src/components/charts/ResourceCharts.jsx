import { Bar, Doughnut } from 'react-chartjs-2';
import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip);

const palette = ['#3478f6', '#16845b', '#d97706', '#8066bc', '#dc2626', '#0e7490', '#db2777'];

export function ResourceCharts({ data }) {
  const labels = data?.labels || [];
  const amounts = data?.datasets?.[0]?.data || [];
  const percentages = data?.percentages || [];
  const colors = labels.map((_, index) => palette[index % palette.length]);
  const chartData = {
    labels,
    datasets: [{ data: amounts, backgroundColor: colors, borderRadius: 6 }],
  };
  const doughnutData = {
    labels,
    datasets: [{ data: percentages, backgroundColor: colors, borderWidth: 0 }],
  };
  const amountLabel = (context) => `${context.label}: $${Number(context.parsed.y ?? context.parsed).toFixed(2)}`;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
      <div className="h-72 min-w-0" aria-label="Resource spend bar chart">
        <Bar data={chartData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: amountLabel } } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: (value) => `$${Number(value).toFixed(2)}` } } } }} />
      </div>
      <div className="flex min-w-0 flex-col items-center">
        <div className="h-56 w-full max-w-64" aria-label="Resource spend percentage doughnut chart">
          <Doughnut data={doughnutData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (context) => `${context.label}: ${context.parsed}%` } } } }} />
        </div>
        <ul className="mt-3 grid w-full gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {labels.map((label, index) => (
            <li key={label} className="flex min-w-0 items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2"><span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors[index] }} /><span className="truncate">{label}</span></span>
              <span className="shrink-0 font-medium">{percentages[index] ?? 0}%</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
