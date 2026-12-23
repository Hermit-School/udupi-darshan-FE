import { Component, inject } from '@angular/core';
import { AnalyticsChoice } from '../../legal/analytics-choice.service';

@Component({ standalone: false, selector: 'app-footer',
  templateUrl: './footer.component.html', styleUrls: ['./footer.component.scss']
})
export class FooterComponent {
  readonly analytics = inject(AnalyticsChoice);
}
