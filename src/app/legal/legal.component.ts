import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  standalone: true,
  imports: [RouterLink],
  templateUrl: './legal.component.html',
  styleUrl: './legal.component.scss'
})
export class LegalComponent {
  readonly page = inject(ActivatedRoute).snapshot.data['page'];
  readonly contact = 'udupidarshan88@gmail.com';
}
