using System;
using System.Runtime.CompilerServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Threading;

namespace ShirOS.Native {
    public static class ScrollBarActivity {
        public static readonly DependencyProperty IsActiveProperty =
            DependencyProperty.RegisterAttached("IsActive", typeof(bool), typeof(ScrollBarActivity));

        public static bool GetIsActive(DependencyObject target) {
            return (bool)target.GetValue(IsActiveProperty);
        }

        public static void SetIsActive(DependencyObject target, bool value) {
            target.SetValue(IsActiveProperty, value);
        }

        static readonly ConditionalWeakTable<ScrollBar, DispatcherTimer> timers =
            new ConditionalWeakTable<ScrollBar, DispatcherTimer>();

        static ScrollBarActivity() {
            EventManager.RegisterClassHandler(typeof(ScrollViewer), ScrollViewer.ScrollChangedEvent,
                new ScrollChangedEventHandler(OnScrollChanged), true);
        }

        internal static void Initialize() { }

        static void OnScrollChanged(object sender, ScrollChangedEventArgs e) {
            var viewer = (ScrollViewer)sender;
            if (!ReferenceEquals(e.OriginalSource, viewer) || viewer.Template == null) return;
            if (e.VerticalChange != 0) Reveal(viewer, "PART_VerticalScrollBar");
            if (e.HorizontalChange != 0) Reveal(viewer, "PART_HorizontalScrollBar");
        }

        static void Reveal(ScrollViewer viewer, string partName) {
            var bar = viewer.Template.FindName(partName, viewer) as ScrollBar;
            if (bar == null || !bar.IsVisible) return;

            var timer = timers.GetValue(bar, CreateTimer);
            SetIsActive(bar, true);
            timer.Stop();
            timer.Start();
        }

        static DispatcherTimer CreateTimer(ScrollBar bar) {
            var timer = new DispatcherTimer(DispatcherPriority.Background) {
                Interval = TimeSpan.FromMilliseconds(600)
            };
            timer.Tick += (sender, e) => {
                timer.Stop();
                SetIsActive(bar, false);
            };
            return timer;
        }
    }
}
